import { type JSX, useState } from 'react';
import { House } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePixels } from '../../../utils/pixels';
import { LandscapeCanvas } from '../LandscapeCanvas';
import '../../Home/home.css';

/**
 * The view on New: the village for a project, the camp for a session, with the
 * way back to Home in its corner. The rest is scenery and can't be pressed. It
 * is the first thing to give way when the screen is short: under 560px of
 * height a phone would have no room left for three paused rows, so it is left
 * out there, as it is with pixel art off. A phone held sideways has a lower
 * one, without the top of the sky, so that the houses or the tents are in it.
 */
export function StartStrip({ kind }: { kind: 'project' | 'session' }): JSX.Element | null {
  const [trouble, setTrouble] = useState(false);
  if (!usePixels() || trouble) return null;
  return (
    <div
      data-testid="start-strip"
      className="relative -mx-4 mt-1 min-h-0 basis-[156px] overflow-hidden max-md:[@media(max-height:559px)]:hidden md:mx-0 md:mt-6 md:shrink-0 md:[@media(max-height:559px)]:mt-3 md:[@media(max-height:559px)]:basis-[108px]"
    >
      <LandscapeCanvas scene={kind === 'project' ? 'village' : 'camp'} onTrouble={() => setTrouble(true)} className="h-[156px] md:[@media(max-height:559px)]:-mt-10" />
      <Link to="/" className="home-chip home-back" data-testid="start-strip-home">
        <House size={15} strokeWidth={1.7} aria-hidden />
        Home
      </Link>
    </div>
  );
}
