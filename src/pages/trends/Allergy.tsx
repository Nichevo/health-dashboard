import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { Tile } from '../../ui/Tile';
import { monthYear, shortDate } from '../../ui/format';
import { ALLERGY_WORDS, allergyDays, byMonth, clearedByEvening, summarise } from '../../calc/allergy';
import { Card } from './common';
import { CheckInCard } from '../CheckIn';

// Allergy: days with sneezing, runny nose, itchy eyes… from the mid-morning and evening check-ins (midday on older days).
// How many lately, the last 4 weeks day by day, each month, which symptoms, and
// whether the antihistamine seems to be working (symptoms still there on the days it was taken).

export function AllergyTopic() {
  const { model } = useApp();
  if (!model) return null;
  const today = todayIso();
  const year = allergyDays(model.checkins, model.byDate, model.supps.log, addDays(today, -365), today);
  const last30 = summarise(year.slice(-30));
  const before30 = summarise(year.slice(-60, -30));
  const cleared = clearedByEvening(model.checkins, addDays(today, -29), today);
  const grid = year.slice(-28);
  const months = byMonth(year, today);
  const maxMonth = Math.max(1, ...months.map((m) => m.allergy));
  const yearSum = summarise(year);
  const first = model.checkins.find((c) => Object.keys(c.values).some((k) => k.startsWith('allergy')));
  const lead = grid.length ? (new Date(`${grid[0].date}T12:00:00`).getDay() + 6) % 7 : 0;
  return (
    <div class="stack">
      <CheckInCard model={model} />
      {!first && <div class="card muted">No allergy answers yet. It's asked in the mid-morning and evening check-ins on Today: None, Mild, Moderate or Bad.</div>}
      {first && (
        <>
          <div class="tiles three">
            <Tile label="Allergy days, 30 d" value={`${last30.allergyDays}`} sub={before30.answered ? `${before30.allergyDays} the 30 before` : `of ${last30.answered} answered`} />
            <Tile label="Antihistamine, 30 d" value={`${last30.antihistamineDays} d`} sub={last30.antiStill ? `${last30.antiStill} still with symptoms` : 'days ticked'} />
            <Tile label="Answered" value={`${last30.answered}`} sub="of the last 30 days" />
            {cleared.days > 0 && <Tile label="Cleared by evening, 30 d" value={`${cleared.cleared} of ${cleared.days}`} sub="days with symptoms earlier on" />}
          </div>

          <Card title="Last 4 weeks" note="Each square is the worst answer of that day (mid-morning and evening, or midday on older days). A dot underneath means an antihistamine was ticked that day.">
            <div class="allergy-grid" role="img" aria-label={`Allergy each day for the last 4 weeks: ${grid.filter((d) => (d.level ?? 0) > 0).length} days with symptoms`}>
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => <span key={`h${i}`} class="allergy-dow" aria-hidden="true">{w}</span>)}
              {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} aria-hidden="true" />)}
              {grid.map((d) => (
                <span key={d.date} class="allergy-cell" title={`${shortDate(d.date)}: ${d.level == null ? 'not answered' : ALLERGY_WORDS[d.level]}${d.symptoms.length ? ` (${d.symptoms.join(', ').toLowerCase()})` : ''}${d.antihistamine ? ', antihistamine' : ''}`}>
                  <span class={`allergy-sq lv${d.level ?? 'x'}`} />
                  <span class={`allergy-dot${d.antihistamine ? ' on' : ''}`} />
                </span>
              ))}
            </div>
            <div class="allergy-legend small">
              {ALLERGY_WORDS.map((w, i) => <span key={w}><span class={`allergy-sq lv${i}`} />{w}</span>)}
              <span><span class="allergy-sq lvx" />Not answered</span>
              <span><span class="allergy-dot on" />Antihistamine</span>
            </div>
          </Card>

          <Card title="Is the antihistamine working?" note="Antihistamine days in the last year that have an allergy answer. If you took one and still ticked symptoms, it likely didn't do the job that day.">
            {yearSum.antiStill + yearSum.antiClear === 0 ? (
              <div class="small muted">No antihistamine days with an allergy answer yet. Tick it in the check-in (Mild or worse) or in your supplements.</div>
            ) : (
              <div class="stack" style={{ gap: '6px' }}>
                <div><b>{yearSum.antiClear}</b> of {yearSum.antiStill + yearSum.antiClear} days clear · <b>{yearSum.antiStill}</b> still with symptoms</div>
                <div class="allergy-split" aria-hidden="true">
                  <span class="clear" style={{ flex: yearSum.antiClear }} />
                  <span class="still" style={{ flex: yearSum.antiStill }} />
                </div>
              </div>
            )}
          </Card>

          <Card title="Allergy days each month" note="Days Mild or worse, out of the days answered. Once there's a year of answers, Weekdays and seasons shows Allergy by season too.">
            <div class="allergy-months">
              {months.map((m) => (
                <div key={m.month} class="allergy-month" title={`${monthYear(`${m.month}-01`)}: ${m.allergy} of ${m.answered} days`}>
                  <span class="n small">{m.answered ? m.allergy : ''}</span>
                  <span class="bar" style={{ height: `${Math.round((m.allergy / maxMonth) * 80)}px` }} />
                  <span class="small muted">{new Date(`${m.month}-15T12:00:00`).toLocaleDateString('en-NZ', { month: 'short' })}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Symptoms, last 30 days" note="Days each one was ticked.">
            {!last30.symptoms.length ? <div class="small muted">None ticked in the last 30 days.</div> : (
              <div class="allergy-syms">
                {last30.symptoms.map((s) => (
                  <div key={s.name} class="allergy-sym">
                    <span>{s.name}</span>
                    <span class="bar"><span style={{ width: `${Math.round((s.days / last30.symptoms[0].days) * 100)}%` }} /></span>
                    <b>{s.days}</b>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
