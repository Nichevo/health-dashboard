import { useMemo } from 'preact/hooks';
import { picturesFor, poseMarkup } from './movePictures';

let uid = 0;

/** Start and finish (or hold and avoid) pictures for a move. */
export function MovePictures({ k, name }: { k: string; name: string }) {
  const pics = picturesFor(k);
  const ids = useMemo(() => [`mp${++uid}`, `mp${++uid}`], []);
  if (!pics) return null;
  const [a, b] = pics;
  const labels = b.avoid ? ['Hold', `Avoid: ${b.avoid.toLowerCase()}`] : [a.caption ?? '1 · Start', b.caption ?? '2 · Finish'];
  return (
    <div class="move-pics">
      {[a, b].map((p, i) => (
        <figure key={i} class={`move-pic${b.avoid && i === 1 ? ' avoid' : ''}`}>
          {/* Static markup built from our own pose data, never from user input. */}
          <svg viewBox="0 -18 200 142" role="img" aria-label={`${name}: ${labels[i]}`} dangerouslySetInnerHTML={{ __html: poseMarkup(p, ids[i]) }} />
          <figcaption>{labels[i]}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/** A small finish-position picture for lists. */
export function MoveThumb({ k }: { k: string }) {
  const pics = picturesFor(k);
  const id = useMemo(() => `mt${++uid}`, []);
  if (!pics) return <span class="move-thumb" />;
  const p = pics[1].avoid ? pics[0] : pics[1];
  return <svg class="move-thumb" viewBox="0 -18 200 142" aria-hidden="true" dangerouslySetInnerHTML={{ __html: poseMarkup(p, id) }} />;
}
