/**
 * Currency- and shell-variable-safe LaTeX math support for Lattice markdown.
 *
 * Supports:
 *  - Display math: `$$...$$` (single-line or multi-line) and `\[...\]` on its
 *    own block (including inside blockquotes and lists, and interrupting a
 *    preceding paragraph). Unclosed blocks while streaming fall back to plain
 *    text instead of flashing KaTeX parse errors.
 *  - Inline math: `$...$`, inline `$$...$$`, `\(...\)`, and inline `\[...\]`.
 *  - Pandoc-style boundary checks on single `$...$` plus immediate bail-out on
 *    any invalid unescaped `$`, so prose like `$50 and $100`, `$5-$10`,
 *    `Cost is $50 ($y_w$)`, and `$HOME and $PATH` stay literal text.
 *  - Fenced ```math blocks (handled natively by `rehype-katex`).
 *
 * Emits standard `math` / `inlineMath` mdast nodes with HAST `language-math` +
 * `math-display` / `math-inline` classes so `rehype-katex` renders them before
 * react-markdown's `pre`/`code` components run.
 */

import type { Options as ReactMarkdownOptions } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import type { Options as RehypeKatexOptions } from 'rehype-katex';

type Code = number | null;
type State = (code: Code) => State | undefined;

interface Token {
  type: string;
}

interface Effects {
  enter: (type: string) => Token;
  exit: (type: string) => Token;
  consume: (code: Code) => void;
  attempt: (construct: Construct, ok: State, nok: State) => State;
  check: (construct: Construct, ok: State, nok: State) => State;
}

interface TokenizeContext {
  interrupt?: boolean;
  now: () => { line: number; column: number; offset: number };
  parser: {
    lazy: Record<number, boolean>;
  };
}

interface Construct {
  name?: string;
  concrete?: boolean;
  partial?: boolean;
  tokenize: (this: TokenizeContext, effects: Effects, ok: State, nok: State) => State;
}

interface MicromarkExtension {
  flow?: Record<number, Construct>;
  text?: Record<number, Construct>;
}

interface CompileNode {
  type: string;
  value?: string;
  data?: Record<string, unknown>;
}

interface CompileContext {
  enter: (node: CompileNode, token: Token) => void;
  exit: (token: Token) => void;
  buffer: () => void;
  resume: () => string;
  stack: CompileNode[];
  sliceSerialize: (token: Token) => string;
}

interface FromMarkdownExtension {
  enter: Record<string, (this: CompileContext, token: Token) => void>;
  exit: Record<string, (this: CompileContext, token: Token) => void>;
}

interface ProcessorData {
  micromarkExtensions?: MicromarkExtension[];
  fromMarkdownExtensions?: FromMarkdownExtension[];
}

interface UnifiedProcessor {
  data: () => object;
}

const CODE_DOLLAR = 36; // $
const CODE_PAREN_OPEN = 40; // (
const CODE_PAREN_CLOSE = 41; // )
const CODE_BRACKET_OPEN = 91; // [
const CODE_BACKSLASH = 92; // \
const CODE_BRACKET_CLOSE = 93; // ]

function isLineEnding(code: Code): boolean {
  return code !== null && code <= -3;
}

function isSpaceOrTab(code: Code): boolean {
  return code === -2 || code === -1 || code === 32;
}

function isWhitespaceOrEof(code: Code): boolean {
  return code === null || isLineEnding(code) || isSpaceOrTab(code);
}

function isAsciiDigit(code: Code): boolean {
  return code !== null && code >= 48 && code <= 57;
}

function isWordOrBackslash(code: Code): boolean {
  if (code === null) return false;
  return (
    code === CODE_BACKSLASH
    || code === 95 // _
    || (code >= 48 && code <= 57) // 0-9
    || (code >= 65 && code <= 90) // A-Z
    || (code >= 97 && code <= 122) // a-z
  );
}

const nonLazyContinuation: Construct = {
  partial: true,
  tokenize(effects, ok, nok) {
    return (code) => {
      if (!isLineEnding(code)) return nok(code);
      effects.enter('lineEnding');
      effects.consume(code);
      effects.exit('lineEnding');
      return (next) => (this.parser.lazy[this.now().line] ? nok(next) : ok(next));
    };
  },
};

/**
 * Flow display math: `$$...$$` or `\[...\]` spanning one or more lines,
 * ending at the matching closing delimiter followed only by optional spaces
 * and a line ending or EOF.
 */
function createMathFlowConstruct(mode: 'dollar' | 'bracket'): Construct {
  const openFirst = mode === 'dollar' ? CODE_DOLLAR : CODE_BACKSLASH;
  const openSecond = mode === 'dollar' ? CODE_DOLLAR : CODE_BRACKET_OPEN;
  const closeFirst = mode === 'dollar' ? CODE_DOLLAR : CODE_BACKSLASH;
  const closeSecond = mode === 'dollar' ? CODE_DOLLAR : CODE_BRACKET_CLOSE;

  return {
    name: mode === 'dollar' ? 'mathFlowDollar' : 'mathFlowBracket',
    concrete: true,
    tokenize(effects, ok, nok) {
      let hasContent = false;
      let valueOpen = false;

      const closeDelimiter: Construct = {
        partial: true,
        tokenize(closeEffects, closeOk, closeNok) {
          return function start(code) {
            if (code !== closeFirst) return closeNok(code);
            closeEffects.enter('mathFlowFence');
            closeEffects.consume(code);
            return second;
          };

          function second(code: Code): State | undefined {
            if (code !== closeSecond) return closeNok(code);
            closeEffects.consume(code);
            closeEffects.exit('mathFlowFence');
            return trailingSpaces;
          }

          function trailingSpaces(code: Code): State | undefined {
            if (isSpaceOrTab(code)) {
              closeEffects.enter('whitespace');
              return consumeTrailingSpaces(code);
            }
            if (code === null || isLineEnding(code)) {
              return hasContent ? closeOk(code) : closeNok(code);
            }
            return closeNok(code);
          }

          function consumeTrailingSpaces(code: Code): State | undefined {
            if (isSpaceOrTab(code)) {
              closeEffects.consume(code);
              return consumeTrailingSpaces;
            }
            closeEffects.exit('whitespace');
            if (code === null || isLineEnding(code)) {
              return hasContent ? closeOk(code) : closeNok(code);
            }
            return closeNok(code);
          }
        },
      };

      // Reject `$$foo$$ bar` as flow math so it falls back to inline math in a paragraph.
      const inlineCloseWithTrailingText: Construct = {
        partial: true,
        tokenize(checkEffects, checkOk, checkNok) {
          return function start(code) {
            if (code !== closeFirst) return checkNok(code);
            checkEffects.enter('mathFlowFence');
            checkEffects.consume(code);
            return second;
          };

          function second(code: Code): State | undefined {
            if (code !== closeSecond) return checkNok(code);
            checkEffects.consume(code);
            checkEffects.exit('mathFlowFence');
            return afterClose;
          }

          function afterClose(code: Code): State | undefined {
            if (isSpaceOrTab(code)) {
              checkEffects.enter('whitespace');
              return consumeSpaces(code);
            }
            return code !== null && !isLineEnding(code) ? checkOk(code) : checkNok(code);
          }

          function consumeSpaces(code: Code): State | undefined {
            if (isSpaceOrTab(code)) {
              checkEffects.consume(code);
              return consumeSpaces;
            }
            checkEffects.exit('whitespace');
            return code !== null && !isLineEnding(code) ? checkOk(code) : checkNok(code);
          }
        },
      };

      const closeValueIfOpen = () => {
        if (valueOpen) {
          effects.exit('mathFlowValue');
          valueOpen = false;
        }
      };

      return function start(code) {
        if (code !== openFirst) return nok(code);
        effects.enter('mathFlow');
        effects.enter('mathFlowFence');
        effects.consume(code);
        return openSecondState;
      };

      function openSecondState(code: Code): State | undefined {
        if (code !== openSecond) return nok(code);
        effects.consume(code);
        effects.exit('mathFlowFence');
        return lineContent;
      }

      function lineContent(code: Code): State | undefined {
        if (code === null) {
          return nok(code);
        }
        if (isLineEnding(code)) {
          closeValueIfOpen();
          return effects.check(nonLazyContinuation, consumeLineBreak, nok)(code);
        }
        if (code === closeFirst) {
          closeValueIfOpen();
          return effects.attempt(
            closeDelimiter,
            afterClosingFence,
            effects.check(inlineCloseWithTrailingText, nok, consumeContentChar),
          )(code);
        }
        return consumeContentChar(code);
      }

      function consumeLineBreak(code: Code): State | undefined {
        effects.enter('mathFlowLineEnding');
        effects.consume(code);
        effects.exit('mathFlowLineEnding');
        return lineContent;
      }

      function consumeContentChar(code: Code): State | undefined {
        if (code === null) return nok(code);
        if (!valueOpen) {
          effects.enter('mathFlowValue');
          valueOpen = true;
        }
        if (code === CODE_BACKSLASH) {
          hasContent = true;
          effects.consume(code);
          return afterBackslash;
        }
        if (!isSpaceOrTab(code)) hasContent = true;
        effects.consume(code);
        return lineContent;
      }

      function afterBackslash(code: Code): State | undefined {
        if (code === null) return nok(code);
        if (isLineEnding(code)) {
          return lineContent(code);
        }
        effects.consume(code);
        return lineContent;
      }

      function afterClosingFence(code: Code): State | undefined {
        effects.exit('mathFlow');
        return ok(code);
      }
    },
  };
}

/**
 * Inline dollar math: single `$...$` with Pandoc boundary rules and
 * currency/shell-variable safety, plus inline `$$...$$`.
 */
const mathTextDollar: Construct = {
  name: 'mathTextDollar',
  tokenize(effects, ok, nok) {
    let prevCode: Code = null;
    let hasContent = false;
    let valueOpen = false;

    const closeValueIfOpen = () => {
      if (valueOpen) {
        effects.exit('mathTextValue');
        valueOpen = false;
      }
    };

    const closeDoubleDollar: Construct = {
      partial: true,
      tokenize(closeEffects, closeOk, closeNok) {
        return function start(code) {
          if (code !== CODE_DOLLAR) return closeNok(code);
          closeEffects.enter('mathTextFence');
          closeEffects.consume(code);
          return second;
        };

        function second(code: Code): State | undefined {
          if (code !== CODE_DOLLAR) return closeNok(code);
          closeEffects.consume(code);
          closeEffects.exit('mathTextFence');
          return hasContent ? closeOk(code) : closeNok(code);
        }
      },
    };

    return function start(code) {
      if (code !== CODE_DOLLAR) return nok(code);
      effects.enter('mathText');
      effects.enter('mathTextFence');
      effects.consume(code);
      return afterFirstDollar;
    };

    function afterFirstDollar(code: Code): State | undefined {
      if (code === CODE_DOLLAR) {
        effects.consume(code);
        effects.exit('mathTextFence');
        return doubleContent;
      }
      // Single `$` cannot open when followed immediately by whitespace or EOF.
      if (isWhitespaceOrEof(code)) return nok(code);
      effects.exit('mathTextFence');
      effects.enter('mathTextValue');
      valueOpen = true;
      return singleContent(code);
    }

    function singleContent(code: Code): State | undefined {
      if (code === null) return nok(code);
      if (code === CODE_BACKSLASH) {
        hasContent = true;
        effects.consume(code);
        return singleAfterBackslash;
      }
      if (code === CODE_DOLLAR) {
        // An unescaped `$` either closes this math span validly or aborts it
        // immediately so `$50 ... $y_w$` never swallows the text in between.
        if (!hasContent || isWhitespaceOrEof(prevCode)) return nok(code);
        closeValueIfOpen();
        effects.enter('mathTextFence');
        effects.consume(code);
        effects.exit('mathTextFence');
        return afterSingleClose;
      }
      if (!isWhitespaceOrEof(code)) hasContent = true;
      prevCode = code;
      effects.consume(code);
      return singleContent;
    }

    function singleAfterBackslash(code: Code): State | undefined {
      if (code === null) return nok(code);
      // Treat escaped characters (e.g. `\$`, `\ `, `\{`) as non-boundary tokens.
      prevCode = isLineEnding(code) ? code : 0;
      effects.consume(code);
      return singleContent;
    }

    function afterSingleClose(code: Code): State | undefined {
      // Closing `$` followed by a digit (`$5-$10`, `($50) ($100)`) or another
      // `$` (`$50 $$x$$`) is not inline math.
      if (isAsciiDigit(code) || code === CODE_DOLLAR) return nok(code);
      // A `$` immediately after `(` or `[` and before a word/backslash
      // (`Cost is $50 ($y_w$)`, `($HOME) ($PATH)`) is an opening delimiter, not a closer.
      if ((prevCode === CODE_PAREN_OPEN || prevCode === CODE_BRACKET_OPEN) && isWordOrBackslash(code)) {
        return nok(code);
      }
      effects.exit('mathText');
      return ok(code);
    }

    function doubleContent(code: Code): State | undefined {
      if (code === null) return nok(code);
      if (code === CODE_DOLLAR) {
        closeValueIfOpen();
        return effects.attempt(closeDoubleDollar, finishDouble, consumeDoubleContentChar)(code);
      }
      return consumeDoubleContentChar(code);
    }

    function consumeDoubleContentChar(code: Code): State | undefined {
      if (code === null) return nok(code);
      if (!valueOpen) {
        effects.enter('mathTextValue');
        valueOpen = true;
      }
      if (code === CODE_BACKSLASH) {
        hasContent = true;
        effects.consume(code);
        return doubleAfterBackslash;
      }
      if (!isWhitespaceOrEof(code)) hasContent = true;
      effects.consume(code);
      return doubleContent;
    }

    function doubleAfterBackslash(code: Code): State | undefined {
      if (code === null) return nok(code);
      effects.consume(code);
      return doubleContent;
    }

    function finishDouble(code: Code): State | undefined {
      effects.exit('mathText');
      return ok(code);
    }
  },
};

/**
 * Inline LaTeX delimiters `\(...\)` and inline `\[...\]`.
 */
const mathTextLatex: Construct = {
  name: 'mathTextLatex',
  tokenize(effects, ok, nok) {
    let openChar: Code = null;
    let closeChar: Code = null;
    let hasContent = false;
    let valueOpen = false;

    const closeValueIfOpen = () => {
      if (valueOpen) {
        effects.exit('mathTextValue');
        valueOpen = false;
      }
    };

    const closeEscaped: Construct = {
      partial: true,
      tokenize(closeEffects, closeOk, closeNok) {
        return function start(code) {
          if (code !== CODE_BACKSLASH) return closeNok(code);
          closeEffects.enter('mathTextFence');
          closeEffects.consume(code);
          return second;
        };

        function second(code: Code): State | undefined {
          if (code !== closeChar) return closeNok(code);
          closeEffects.consume(code);
          closeEffects.exit('mathTextFence');
          return hasContent ? closeOk(code) : closeNok(code);
        }
      },
    };

    const nestedOpen: Construct = {
      partial: true,
      tokenize(checkEffects, checkOk, checkNok) {
        return function start(code) {
          if (code !== CODE_BACKSLASH) return checkNok(code);
          checkEffects.enter('mathTextFence');
          checkEffects.consume(code);
          return (next) => {
            if (next !== openChar) return checkNok(next);
            checkEffects.consume(next);
            checkEffects.exit('mathTextFence');
            return checkOk(next);
          };
        };
      },
    };

    return function start(code) {
      if (code !== CODE_BACKSLASH) return nok(code);
      effects.enter('mathText');
      effects.enter('mathTextFence');
      effects.consume(code);
      return afterOpenBackslash;
    };

    function afterOpenBackslash(code: Code): State | undefined {
      if (code === CODE_PAREN_OPEN) {
        openChar = CODE_PAREN_OPEN;
        closeChar = CODE_PAREN_CLOSE;
      } else if (code === CODE_BRACKET_OPEN) {
        openChar = CODE_BRACKET_OPEN;
        closeChar = CODE_BRACKET_CLOSE;
      } else {
        return nok(code);
      }
      effects.consume(code);
      effects.exit('mathTextFence');
      return content;
    }

    function content(code: Code): State | undefined {
      if (code === null) return nok(code);
      if (code === CODE_BACKSLASH) {
        closeValueIfOpen();
        return effects.attempt(
          closeEscaped,
          finish,
          effects.check(nestedOpen, nok, consumeEscapedPair),
        )(code);
      }
      if (!valueOpen) {
        effects.enter('mathTextValue');
        valueOpen = true;
      }
      if (!isWhitespaceOrEof(code)) hasContent = true;
      effects.consume(code);
      return content;
    }

    function consumeEscapedPair(code: Code): State | undefined {
      if (code === null) return nok(code);
      if (!valueOpen) {
        effects.enter('mathTextValue');
        valueOpen = true;
      }
      hasContent = true;
      effects.consume(code);
      return afterContentBackslash;
    }

    function afterContentBackslash(code: Code): State | undefined {
      if (code === null) return nok(code);
      effects.consume(code);
      return content;
    }

    function finish(code: Code): State | undefined {
      effects.exit('mathText');
      return ok(code);
    }
  },
};

function mathSyntax(): MicromarkExtension {
  return {
    flow: {
      [CODE_DOLLAR]: createMathFlowConstruct('dollar'),
      [CODE_BACKSLASH]: createMathFlowConstruct('bracket'),
    },
    text: {
      [CODE_DOLLAR]: mathTextDollar,
      [CODE_BACKSLASH]: mathTextLatex,
    },
  };
}

function mathFromMarkdown(): FromMarkdownExtension {
  const enterMathFlow = function (this: CompileContext, token: Token): void {
    this.enter({ type: 'math', value: '' }, token);
    this.buffer();
  };

  const exitMathFlow = function (this: CompileContext, token: Token): void {
    const value = this.resume().replace(/^\r?\n|\r?\n$/g, '');
    const node = this.stack[this.stack.length - 1];
    node.value = value;
    node.data = {
      hName: 'pre',
      hChildren: [
        {
          type: 'element',
          tagName: 'code',
          properties: { className: ['language-math', 'math-display'] },
          children: [{ type: 'text', value }],
        },
      ],
    };
    this.exit(token);
  };

  const enterMathText = function (this: CompileContext, token: Token): void {
    this.enter({ type: 'inlineMath', value: '' }, token);
    this.buffer();
  };

  const exitMathText = function (this: CompileContext, token: Token): void {
    const value = this.resume();
    const node = this.stack[this.stack.length - 1];
    node.value = value;
    node.data = {
      hName: 'code',
      hProperties: { className: ['language-math', 'math-inline'] },
      hChildren: [{ type: 'text', value }],
    };
    this.exit(token);
  };

  const enterValue = function (this: CompileContext, token: Token): void {
    this.enter({ type: 'text', value: '' }, token);
  };

  const exitValue = function (this: CompileContext, token: Token): void {
    const node = this.stack[this.stack.length - 1];
    node.value = this.sliceSerialize(token);
    this.exit(token);
  };

  const exitLineEnding = function (this: CompileContext, token: Token): void {
    const node = this.stack[this.stack.length - 1];
    node.value = '\n';
    this.exit(token);
  };

  return {
    enter: {
      mathFlow: enterMathFlow,
      mathText: enterMathText,
      mathFlowValue: enterValue,
      mathTextValue: enterValue,
      mathFlowLineEnding: enterValue,
    },
    exit: {
      mathFlow: exitMathFlow,
      mathText: exitMathText,
      mathFlowValue: exitValue,
      mathTextValue: exitValue,
      mathFlowLineEnding: exitLineEnding,
    },
  };
}

/**
 * Remark plugin that parses display and inline LaTeX math without breaking
 * dollar amounts (`$50 and $100`) or shell variables (`$HOME`).
 */
export function remarkMathSafe(this: UnifiedProcessor): void {
  const data = this.data() as ProcessorData;
  const micromarkExtensions = data.micromarkExtensions ?? (data.micromarkExtensions = []);
  const fromMarkdownExtensions = data.fromMarkdownExtensions ?? (data.fromMarkdownExtensions = []);
  micromarkExtensions.push(mathSyntax());
  fromMarkdownExtensions.push(mathFromMarkdown());
}

const KATEX_OPTIONS: RehypeKatexOptions = {
  strict: 'ignore',
  errorColor: '#a8a29e',
};

/** Shared rehype plugin list for KaTeX rendering across Lattice markdown surfaces. */
export const mathRehypePlugins: NonNullable<ReactMarkdownOptions['rehypePlugins']> = [[rehypeKatex, KATEX_OPTIONS]];
