/**
 * The names people are given. They come from all over, and none says what
 * somebody does or whether they are a man or a woman. Left out are the names
 * of models, so that nobody here is taken for one of them.
 */
import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';

const FIRST = `Alder Amari Anouk Arden Ari Asa Aspen Auden Ayo Azra Bao Basil Bay Bellamy Birch Blue Bly Bram Briar Brisa Bryn Calla Callum Cato Cedar Ceri Chidi Ciro Clove Cody Coral Cosmo Cove Cyan
Dara Dax Dell Desta Devi Dune Echo Eddy Eira Elio Ember Emlyn Enzo Esme Ever Ezra Farrow Fennel Fern Finch Fitz Flint Flora Fox Frost Gale Garnet Gorse Greer Gwil Hana Harlow Haru Haven Hazel Heron Hollis Huck Ibis Ida Ike Ilse Imani Indigo Ines Io Iris Ivo Ivy
Jae Jarrah Jem Jonah Jora Jory Juna Juniper Kaia Kei Kestrel Kiran Kit Koa Kofi Lark Laurel Leif Lennox Linden Linus Lior Liv Lotte Lowen Luca Lumi Lux Mabel Mael Maple Marlow Mattis Merle Mika Milo Mina Mira Moss Myrtle
Nadia Nell Nico Niko Nima Noor Nova Oak Odette Olive Omar Onyx Oona Opal Orla Orson Otis Otto Pascal Paz Pearl Perry Petra Pike Pilar Pip Piper Plum Poe Poppy Priya Quill Quinn Rafi Remy Ren Rhea Rhys Rio Robin Roma Rosa Rowan Rue Rumi Rune
Saffron Sage Sami Sasha Senna Silas Sol Soren Sorrel Star Suki Sunny Suri Sylvie Tahi Taj Tamsin Tansy Tariq Tarn Teal Tegan Teo Thea Tilda Timo Toby Tove Tui Uma Una Vega Vesper Vida Wells Willa Winnie Wren Wynn Xan Yara Yoko Yuki Zadie Zaza Zeb Zephyr Zia Zola`.split(/\s+/);
const SECOND = `Ashby Barrow Beck Bellweather Bracken Brook Calder Clay Copse Croft Dale Drift Eastley Fallow Fell Fenn Field Ford Glade Glen Grove Hale Hart Heath Hill Holm Hythe Kerr Lake Lane Leigh Locke Lund Marsh Mead Mere Moor North Orchard Penrose Pike Pond Reed Ridge Rook Rush Shaw Shore Slate Stone Storm Strand Thorn Tide Vale Wade Ward West Wilde Winter Wold Wood Yarrow`.split(' ');

/** Names everybody who has none: somebody just met, and when the server starts, whoever is from before there were names. */
export function nameNew(db: Database.Database): void {
  const nameless = db.prepare('SELECT character_id FROM character_people WHERE name IS NULL ORDER BY met_at, rowid').pluck().all() as string[];
  if (nameless.length === 0) return;
  const taken = new Set((db.prepare('SELECT name FROM character_people WHERE name IS NOT NULL').pluck().all() as string[]).map((name) => name.toLowerCase()));
  for (const id of nameless) {
    const name = nameFor(id, taken);
    db.prepare('UPDATE character_people SET name = ? WHERE character_id = ?').run(name, id);
    taken.add(name.toLowerCase());
  }
}

/** A name nobody has: a first name while there is one left, and then one with a second. The same person is always offered the same ones, in the same order. */
function nameFor(characterId: string, taken: ReadonlySet<string>): string {
  const from = createHash('sha256').update(characterId).digest().readUInt32BE(0);
  const pick = (names: number, name: (i: number) => string): string | undefined => {
    for (let i = 0; i < names; i++) {
      const each = name((from + i) % names);
      if (!taken.has(each.toLowerCase())) return each;
    }
    return undefined;
  };
  return pick(FIRST.length, (i) => FIRST[i])
    // Steps through every pair while changing the first name each time.
    ?? pick(FIRST.length * SECOND.length, (i) => `${FIRST[i % FIRST.length]} ${SECOND[Math.floor(i / FIRST.length)]}`)
    ?? `${FIRST[from % FIRST.length]} ${characterId.slice(-8)}`;
}
