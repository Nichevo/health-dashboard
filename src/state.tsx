import { createContext, type ComponentChildren } from 'preact';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SheetsTimeout, isQuotaError, type NewColumn } from './google/sheets';
import { CantReach, NeedsSignIn, clearTouched, signOut as gSignOut } from './google/auth';
import { LeadChanged, databaseLeads } from './data/leads';
import { addColumn, isSignedIn, quietSignIn, sheetOfOwn, signIn as signInFirst, staysSignedIn, warmUp } from './data/source';
import { dropAfterLogin, keepForAfterLogin, takeAfterLogin, type KeptSave } from './data/afterLogin';
import { loadLocalConfig, saveLocalConfig, type LocalConfig } from './data/local';
import { todayIso } from './data/dates';
import { backUpDatabaseIfDue } from './data/databaseBackup';
import { compareIfDue, sendChanges } from './data/databaseSync';
import { tabCopies } from './data/snapshot';
import { checkOwnReadIfDue } from './data/ownCheck';
import { keepSheetIfBehind } from './data/keepSheet';
import { lookApartIfDue } from './data/apart';
import { addChange, allChanges, sendCells, waitingChanges, type Change } from './data/cells';
import { bringInTimeIfDue } from './data/timeSpentFeed';
import { swapIfDue } from './data/lifeHelper';
import { backUpIfDue, disconnectDropbox, finishDropbox } from './data/dropbox';
import {
  addTest as storeAddTest, addTests as storeAddTests, setTestStatus as storeSetTestStatus, saveFindings as storeSaveFindings, addLifeEvent as storeAddLifeEvent, saveReview as storeSaveReview, saveExperiment as storeSaveExperiment, addLabs as storeAddLabs, saveTargets as storeSaveTargets, endLifeEvent as storeEndLifeEvent, buildModel, cachedSnapshot, clearCache, fetchSnapshot, flushOutbox, sheetUnchanged,
  pendingEntries, saveEntry, saveSettings as storeSaveSettings, type Model,
  flushFastOps, pendingFastOps, saveFast as storeSaveFast, saveFastOp, withPendingFasts, type FastOp,
  flushSleepOps, pendingSleepOps, saveSleepOp, withPendingSleep, saveSleepTap as storeSaveSleepTap, type SleepOp,
  saveBottle as storeSaveBottle, finishBottle as storeFinishBottle,
  addLevelRows as storeAddLevelRows, addExLog as storeAddExLog,
  flushDrinkOps, pendingDrinkOps, saveDrinkOp, saveDrinkBackfill, saveTrackingFastRepairs, withPendingDrinks, importDrinks as storeImportDrinks,
  flushCheckIns, pendingCheckIns, queueCheckIn, withPendingCheckIns, type CheckInOp,
  buildSupps, flushSuppOps, pendingSuppOps, saveSuppOp, saveSuppSettings as storeSaveSuppSettings, uniqueOps, withPendingSupps, withSuppChanges, withXMarks, type SuppChange, type SuppOp,
} from './data/store';
import { buildNights } from './calc/day';
import { dailyFastHours } from './calc/fasts';
import { markShort, type Fast } from './data/fasts';
import type { Bottle } from './data/bottles';
import type { DrinkOp } from './data/drinks';
import type { DrinkMerge, ImportedDrink } from './data/drinkImport';
import type { SleepTap } from './data/sleepTimes';
import type { LogEntry, WritePlan } from './data/write';
import type { FindingRecord } from './data/findings';
import type { TestDef } from './data/tests';
import type { Review } from './data/reviews';
import type { LabResult } from './data/labs';
import type { Target } from './data/targets';
import type { RewardChange } from './data/rewards';
import type { CheckIn } from './data/checkins';
import type { Experiment } from './data/experiments';
import type { LifeEvent } from './data/lifeEvents';
import type { IsoDate } from './data/dates';
import type { LevelChange } from './calc/levels';
import type { ExLogRow } from './data/exercise';
import { pendingLevelRows } from './calc/exerciseModel';

interface AppCtx {
  config: LocalConfig;
  setConfig: (c: LocalConfig) => void;
  model?: Model;
  loading: boolean;
  error?: string;
  signedIn: boolean;
  pending: number;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Reads recent rows (and everything once a day). */
  refresh: () => Promise<void>;
  /** Reads every row of every tab again. */
  refreshAll: () => Promise<void>;
  saveLog: (e: LogEntry) => Promise<{ plan: WritePlan; queued: boolean }>;
  saveSettings: (v: Record<string, string>) => Promise<void>;
  /** Puts a new column in on a tab, with what goes in Settings about it. */
  addField: (tab: string, c: NewColumn, settings?: Record<string, string>) => Promise<void>;
  addTest: (t: Omit<TestDef, 'row'>) => Promise<void>;
  addTests: (ts: Omit<TestDef, 'row'>[]) => Promise<void>;
  setTestStatus: (t: TestDef, status: string) => Promise<void>;
  /** Writes finding records; `quiet` skips the sign-in prompt and the reload (for the daily group update). */
  saveFindings: (recs: Omit<FindingRecord, 'row'>[], quiet?: boolean) => Promise<void>;
  addLifeEvent: (e: Omit<LifeEvent, 'row'>) => Promise<void>;
  /** Saves a Sunday review to the Reviews tab. */
  saveReview: (r: Omit<Review, 'row'>) => Promise<void>;
  /** Saves a check-in. Works offline: it is kept on this device first, then sent. */
  saveCheckIn: (c: Omit<CheckIn, 'row'>) => Promise<void>;
  /** Adds or updates an experiment on the Experiments tab. */
  saveExperiment: (e: Omit<Experiment, 'row'>) => Promise<void>;
  /** Adds blood test results to the Labs tab (none: creates the tab). */
  addLabs: (rows: Omit<LabResult, 'row' | 'value'>[]) => Promise<void>;
  endLifeEvent: (e: LifeEvent, to: string) => Promise<void>;
  /** Saves targets to the Targets tab, and changes to rewards to your Reward Centre. */
  saveTargets: (list: { target: Omit<Target, 'row'>; what: string }[], rewards?: RewardChange[]) => Promise<void>;
  /** Starts or ends a fast. Works offline: the change is queued on this device. */
  fastOp: (op: FastOp) => Promise<void>;
  /** Saves an edited fast (old given) or adds a past one. */
  saveFast: (f: Omit<Fast, 'row'>, old?: Fast) => Promise<void>;
  /** Going to bed or getting up. Works offline: the tap is queued on this device. */
  sleepOp: (op: SleepOp) => Promise<void>;
  /** Saves a changed bed/up time (old given) or adds one. */
  saveSleepTap: (t: Omit<SleepTap, 'row'>, old?: SleepTap) => Promise<void>;
  /**
   * A supplement tick or untick: a Supplement log row, plus the Tracking x when
   * `x` is given. Works offline: both are queued on this device.
   */
  /** A tick or untick, with the Tracking x changes that go with it (one, or one per supplement a bottle counts for). */
  /** A supplement tick or fix, plus Tracking x changes (on `date`, else the op's day). */
  supp: (op: SuppOp, x?: { column: string; on: boolean; date?: IsoDate } | { column: string; on: boolean; date?: IsoDate }[]) => Promise<void>;
  /** Status, usual amount or pill size changes for the Supplement list tab. */
  saveSuppSettings: (changes: SuppChange[]) => Promise<void>;
  /** A new bottle for the Supplement bottles tab. */
  saveBottle: (b: Omit<Bottle, 'id' | 'rows'>, old?: Bottle) => Promise<void>;
  /** Marks a bottle finished (or open again with null). */
  finishBottle: (b: Bottle, date: IsoDate | null) => Promise<void>;
  /** A drink added, changed or removed. Works offline: kept on this device first, then sent. */
  drink: (op: DrinkOp) => Promise<void>;
  /** Adds drinks from a water-app export that aren't in the drinks tab yet, keeping the tab in date order. */
  importDrinks: (drinks: ImportedDrink[]) => Promise<DrinkMerge>;
  /** Level changes for the Exercise levels tab; `quiet` skips the sign-in prompt. */
  saveLevels: (rows: LevelChange[], quiet?: boolean) => Promise<void>;
  /** Changes made to Tracking's cells on the Data page of this device, oldest first. */
  changes: Change[];
  /** Keeps changes to cells on this device and sends them a moment later, so a row of numbers goes in one go. */
  changeCells: (...c: Parameters<typeof addChange>[0][]) => Promise<void>;
  /** Tells that the Data page was opened or left. After it's left nothing waits any more: the other pages show the new numbers. */
  onDataPage: (open: boolean) => void;
  /** Amounts for added moves, to the Exercise log tab. */
  addExLog: (rows: (Omit<ExLogRow, 'row'> & { unit: string })[]) => Promise<void>;
  toast: (msg: string) => void;
  toastMsg?: string;
}

/** `full` reads every row; `auto` is a refresh nobody asked for, skipped when the sheet hasn't changed. */
interface LoadHow { full?: boolean; auto?: boolean }

/** A reload running longer than this is treated as stuck. */
const STUCK_LOAD_MS = 3 * 60_000;

/** Exported so previews and tests can supply a made-up model. */
export const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}

/** No connection, no answer, no sign-in, "too busy" or another place to save to: nothing else would get through either. */
const stopsAll = (e: unknown) => e instanceof LeadChanged || e instanceof NeedsSignIn || e instanceof CantReach || e instanceof SheetsTimeout || e instanceof TypeError || isQuotaError(e);

/** Day log entries, check-ins and changed cells waiting on this device, for the banner. */
const countPending = async () => (await pendingEntries()).length + (await pendingCheckIns()).length + (await waitingChanges()).length;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Shown instead of Google's quota message, which reads like something broke. */
export const BUSY = 'Google asked the app to slow down for a moment. Showing the copy on this device; it will update again by itself in about a minute.';
const AUTO_ON_SHOW_MS = 2 * 60_000;
const AUTO_EVERY_MS = 5 * 60_000;
/** Your own database gets what changed this long after a reload, so a row of taps goes in one go. So does the sheet, once the database leads. */
const SEND_AFTER_MS = 3_000;
/** Changed cells go to the sheet this long after the last one, but the first never waits longer than the second figure. */
const CELLS_AFTER_MS = 2_500;
const CELLS_WITHIN_MS = 10_000;
/** And again this long after a try that failed. */
const CELLS_AGAIN_MS = 60_000;
/** The rest of the app gets the changed numbers once you've stopped typing for this long: rebuilding everything takes a phone a moment. */
const CELLS_RELOAD_MS = 10_000;

export function AppProvider({ children }: { children: ComponentChildren }) {
  const [config, setConfigState] = useState<LocalConfig>(loadLocalConfig);
  const [model, setModel] = useState<Model>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [signedIn, setSignedIn] = useState(staysSignedIn());
  const [pending, setPending] = useState(0);
  const [toastMsg, setToast] = useState<string>();
  const [fastOps, setFastOps] = useState<FastOp[]>([]);
  const [sleepOps, setSleepOps] = useState<SleepOp[]>([]);
  const [suppOps, setSuppOps] = useState<SuppOp[]>([]);
  const [drinkOps, setDrinkOps] = useState<DrinkOp[]>([]);
  const [checkInOps, setCheckInOps] = useState<CheckInOp[]>([]);
  const [changes, setChanges] = useState<Change[]>([]);
  /** The queues on this device have been read, so the model shown includes them. */
  const [ready, setReady] = useState(false);
  // Supplement taps shown at once while they're being saved (the save then reloads the sheet).
  type XMark = { date: IsoDate; column: string; on: boolean };
  const [live, setLive] = useState<{ ops: SuppOp[]; x: XMark[]; changes: SuppChange[] }>({ ops: [], x: [], changes: [] });

  const toast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((m) => (m === msg ? undefined : m)), 3500);
  }, []);

  // The latest config, for handlers called right after setConfig in the same tap.
  const cfg = useRef(config);
  const setConfig = (c: LocalConfig) => {
    saveLocalConfig(c);
    cfg.current = c;
    setConfigState(c);
  };

  /** A device without a sheet needs setting up, but not once your own database leads: that knows which sheet goes with it. */
  const findSheet = async () => {
    const id = await sheetOfOwn();
    if (id && !cfg.current.healthSheetId) setConfig({ ...cfg.current, healthSheetId: id });
  };

  // When the last refresh ran (or was tried), and when to try again after Google said "too busy".
  const lastTry = useRef(0);
  const retryAt = useRef(0);
  /** A reload to do right after the one that's running. */
  const again = useRef<LoadHow | null>(null);

  /** A quiet sign-in check that also keeps the Sign in banner right. True when the sheet can be read. */
  const quiet = useCallback(async () => {
    const s = await quietSignIn();
    // No signal, or the server not answering, isn't a log out: no Sign in banner for those.
    setSignedIn(s !== 'needed');
    if (s === 'needed') warmUp();
    return s === 'ok';
  }, []);

  const dataPage = useRef(false);
  /** Sends changed cells, says so when one couldn't be done, and returns how many were (and how many weren't). */
  const sendAndTell = useCallback(async (sheetId: string) => {
    const ended = await sendCells(sheetId);
    const refused = ended.find((c) => c.state === 'refused');
    // The Data page itself says how the last change ended.
    const seen = dataPage.current && (await allChanges()).pop()?.id === refused?.id;
    if (refused && !seen) toast(`Not saved: ${refused.what}. ${refused.note}`);
    const saved = ended.filter((c) => c.state === 'saved').length;
    return { saved, refused: ended.length - saved };
  }, [toast]);

  const loadOnce = useCallback(async (sheetId: string, how: LoadHow = {}) => {
    // An automatic refresh is skipped when the sheet hasn't changed since the
    // copy on this device was read and nothing is waiting to be sent.
    if (how.auto && !how.full) {
      const waiting = (await pendingEntries()).length + (await pendingFastOps()).length + (await pendingSleepOps()).length + (await pendingSuppOps()).length + (await pendingDrinkOps()).length + (await pendingCheckIns()).length + (await waitingChanges()).length;
      const snap = await cachedSnapshot();
      const sameDay = !!snap?.fullReadAt && todayIso(new Date(snap.fullReadAt)) === todayIso();
      if (!waiting && sameDay && (await sheetUnchanged(sheetId, snap))) {
        lastTry.current = Date.now();
        return;
      }
    }
    setLoading(true);
    setError(undefined);
    try {
      const snap = await fetchSnapshot(sheetId, { full: how.full });
      let m = buildModel(snap);
      // Shown before anything waiting is sent, so one entry the sheet won't
      // take can't leave the app on old data.
      setModel(m);
      setSignedIn(true);
      // One kind of entry failing doesn't hold up the others. No connection or
      // sign-in would fail them all, so those stop here.
      let failed: unknown;
      const attempt = async (send: () => Promise<number>): Promise<number> => {
        try { return await send(); } catch (e) {
          if (stopsAll(e)) throw e;
          failed ??= e;
          stale = true;
          return 0;
        }
      };
      // Queued taps are sent one by one, each against a copy of the sheet that
      // includes the one before. The copy just downloaded serves the first, so a
      // single tap costs one download before it is sent, not two.
      let stale = false;
      const sent = await attempt(() => flushOutbox(sheetId, m));
      if (sent) stale = true;
      const cellsSent = await attempt(async () => (await sendAndTell(sheetId)).saved);
      if (cellsSent) stale = true;
      const fresh = async () => {
        if (stale) m = buildModel(await fetchSnapshot(sheetId));
        stale = true;
        return m;
      };
      const fastSent = await attempt(() => flushFastOps(sheetId, fresh));
      const sleepSent = await attempt(() => flushSleepOps(sheetId, fresh));
      const suppSent = await attempt(() => flushSuppOps(sheetId, fresh));
      const drinkSent = await attempt(() => flushDrinkOps(sheetId, fresh));
      const checkInSent = await attempt(() => flushCheckIns(sheetId, fresh));
      // Caffeine and alcohol for drinks imported before the app logged them, written once.
      const filled = await saveDrinkBackfill(sheetId, stale ? await fresh() : m).catch(() => false);
      // Short fasts saved by an older phone app over the day's real fast in Tracking.
      const repaired = await saveTrackingFastRepairs(sheetId, stale ? await fresh() : m).catch(() => false);
      if (sent || cellsSent || fastSent || sleepSent || suppSent || drinkSent || checkInSent || filled || repaired || failed) {
        const n = sent + (dataPage.current ? 0 : cellsSent);
        if (n) toast(`Synced ${n} saved ${n === 1 ? 'entry' : 'entries'}`);
        m = buildModel(await fetchSnapshot(sheetId));
        setModel(m);
      }
      if (failed) throw failed;
    } catch (e) {
      // The database took over, or the sheet did again: all of this once more, with that one.
      if (e instanceof LeadChanged) again.current = { ...how, auto: false };
      else if (e instanceof NeedsSignIn) setSignedIn(false);
      else if (isQuotaError(e)) {
        // Google's per-minute limit: keep showing the copy we have and try again shortly.
        setError(BUSY);
        retryAt.current = Date.now() + 60_000;
      } else setError(message(e));
    } finally {
      lastTry.current = Date.now();
      setLoading(false);
      setPending(await countPending());
      setFastOps(await pendingFastOps());
      setSleepOps(await pendingSleepOps());
      setSuppOps(await pendingSuppOps());
      setDrinkOps(await pendingDrinkOps());
      setCheckInOps(await pendingCheckIns());
      setChanges(await allChanges());
    }
  }, [toast]);

  const inFlight = useRef<Promise<void> | null>(null);
  const startedAt = useRef(0);
  const sendSoon = useRef<ReturnType<typeof setTimeout>>();
  // One reload at a time. A reload asked for while one is running (another tap)
  // runs once more afterwards, so queued taps are never sent twice.
  const load = useCallback((sheetId: string, how: LoadHow = {}): Promise<void> => {
    // Each request gives up after a minute, so a reload this old is stuck
    // (a phone put to sleep mid-download): start a fresh one instead of waiting on it.
    if (inFlight.current && Date.now() - startedAt.current < STUCK_LOAD_MS) {
      // A tap's reload wins over an automatic one; a full read wins over a quick one.
      const a = again.current;
      again.current = { full: !!(a?.full || how.full), auto: (a ? a.auto : true) && !!how.auto };
      return inFlight.current;
    }
    startedAt.current = Date.now();
    const run = async () => {
      let next: LoadHow | null = how;
      while (next) {
        again.current = null;
        await loadOnce(sheetId, next);
        next = again.current;
      }
      clearTimeout(sendSoon.current);
      // The one that follows gets it: the database, or the sheet once the database leads.
      sendSoon.current = setTimeout(() => void (databaseLeads() ? keepSheetIfBehind(sheetId) : sendChanges(sheetId)), SEND_AFTER_MS);
    };
    const p: Promise<void> = run().finally(() => { if (inFlight.current === p) inFlight.current = null; });
    inFlight.current = p;
    return p;
  }, [loadOnce]);

  // Show the cached copy straight away, then refresh quietly if we can.
  useEffect(() => {
    (async () => {
      const snap = await cachedSnapshot();
      if (snap) {
        try { setModel(buildModel(snap)); } catch { /* stale cache shape: ignore */ }
      }
      setPending(await countPending());
      setFastOps(await pendingFastOps());
      setSleepOps(await pendingSleepOps());
      setSuppOps(await pendingSuppOps());
      setDrinkOps(await pendingDrinkOps());
      setCheckInOps(await pendingCheckIns());
      setChanges(await allChanges());
      setReady(true);
      // Refresh when a sign-in from earlier is still valid or the server can
      // renew it quietly. Otherwise the cached copy shows with a Sign in
      // button; no window pops up on load.
      if (config.healthSheetId && navigator.onLine) {
        if (await quiet()) await load(config.healthSheetId);
      } else {
        if (!config.healthSheetId && navigator.onLine) await findSheet();
        setSignedIn(staysSignedIn());
        if (!staysSignedIn()) warmUp();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A sheet picked or pasted on the Setup page loads straight away.
  const lastSheet = useRef(config.healthSheetId);
  useEffect(() => {
    if (config.healthSheetId === lastSheet.current) return;
    lastSheet.current = config.healthSheetId;
    const id = config.healthSheetId;
    if (id) void quiet().then((ok) => { if (ok) void load(id); });
  }, [config.healthSheetId, load]);

  useEffect(() => {
    const online = () => {
      const id = config.healthSheetId;
      if (id) void quiet().then((ok) => { if (ok) void load(id); });
    };
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [config.healthSheetId, load]);

  // Refreshes by itself: when the app comes back into view with a copy more
  // than 2 minutes old, every 5 minutes while it's open, and a minute after
  // Google asked it to slow down. Only when a quiet sign-in works, so no
  // Google window ever pops up on its own.
  useEffect(() => {
    const id = config.healthSheetId;
    if (!id) return;
    const maybe = (olderThan: number) => {
      if (document.visibilityState !== 'visible' || !navigator.onLine || (inFlight.current && Date.now() - startedAt.current < STUCK_LOAD_MS)) return;
      const now = Date.now();
      const due = now - lastTry.current >= olderThan || (retryAt.current && now >= retryAt.current);
      if (!due) return;
      retryAt.current = 0;
      void quiet().then((ok) => { if (ok) void load(id, { auto: true }); });
    };
    const onShow = () => maybe(AUTO_ON_SHOW_MS);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    const timer = setInterval(() => maybe(AUTO_EVERY_MS), 30_000);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
      clearInterval(timer);
    };
  }, [config.healthSheetId, load]);

  /**
   * Called from a tap (Save, Add): signs in again only if the token ran out.
   * If the page has to go through the dashboard login first, `save` is kept on
   * this device and done once you're back.
   */
  const tapSignIn = async (save?: Omit<KeptSave, 'at'>) => {
    if (isSignedIn()) return;
    await signInFirst(save && (() => keepForAfterLogin(save)));
    setSignedIn(true);
  };

  // Changed cells wait a moment for the next one. They're on this device already, so nothing is lost if the app closes first.
  const cellsDue = useRef<ReturnType<typeof setTimeout>>();
  const cellsSince = useRef(0);
  const cellsReload = useRef<ReturnType<typeof setTimeout>>();
  const sendCellsNow = useCallback(async () => {
    clearTimeout(cellsDue.current);
    cellsSince.current = 0;
    const id = cfg.current.healthSheetId;
    if (!id) return;
    try {
      // No sign-in page opens by itself while you're typing: the banner asks for it.
      if (navigator.onLine && (await quiet())) {
        const { saved, refused } = await sendAndTell(id);
        if (saved || refused) {
          clearTimeout(cellsReload.current);
          // One that couldn't be done means the sheet has something else by now, so that's shown at once.
          cellsReload.current = setTimeout(() => { cellsReload.current = undefined; void load(id); }, dataPage.current && !refused ? CELLS_RELOAD_MS : 0);
        }
      }
    } catch {
      // It waits on this device for the next try.
      clearTimeout(cellsDue.current);
      cellsDue.current = setTimeout(() => void sendCellsNow(), CELLS_AGAIN_MS);
    }
    setChanges(await allChanges());
    setPending(await countPending());
  }, [load, quiet, toast]);
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && cellsSince.current) void sendCellsNow(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [sendCellsNow]);
  const changeCells = async (...c: Parameters<typeof addChange>[0][]) => {
    for (const x of c) await addChange(x);
    setChanges(await allChanges());
    clearTimeout(cellsReload.current);
    cellsReload.current = undefined;
    clearTimeout(cellsDue.current);
    const now = Date.now();
    cellsSince.current ||= now;
    cellsDue.current = setTimeout(() => void sendCellsNow(), dataPage.current ? Math.max(0, Math.min(CELLS_AFTER_MS, cellsSince.current + CELLS_WITHIN_MS - now)) : 0);
  };
  const onDataPage = useCallback((open: boolean) => {
    dataPage.current = open;
    if (open) return;
    if (cellsSince.current) void sendCellsNow();
    else if (cellsReload.current && cfg.current.healthSheetId) {
      clearTimeout(cellsReload.current);
      cellsReload.current = undefined;
      void load(cfg.current.healthSheetId);
    }
  }, [sendCellsNow, load]);

  /** After a tap was put in its queue: sign in if that's needed (it can take the page away), then send it. */
  const sendQueued = async (sheetId: string, wait = false) => {
    if (!navigator.onLine) return;
    try { await tapSignIn(); } catch { /* no sign-in now: it stays on this device */ }
    if (!isSignedIn()) { setSignedIn(staysSignedIn()); return; }
    const p = load(sheetId);
    if (wait) await p;
  };

  // Fasts started or ended offline show straight away.
  const shown = useMemo<Model | undefined>(() => {
    const anyLive = live.ops.length || live.x.length || live.changes.length;
    if (!model || (!fastOps.length && !sleepOps.length && !suppOps.length && !drinkOps.length && !checkInOps.length && !anyLive)) return model;
    let m = model;
    if (drinkOps.length) {
      const drinks = withPendingDrinks(m.food.drinks, drinkOps, m.settings.drinks);
      m = { ...m, food: { ...m.food, drinks } };
    }
    if (checkInOps.length) m = { ...m, checkins: withPendingCheckIns(m.checkins, checkInOps) };
    if (fastOps.length) {
      const fasts = markShort(withPendingFasts(m.fasts, fastOps), m.settings.fastShortHours);
      m = { ...m, fasts, fastDaily: dailyFastHours(fasts) };
    }
    if (sleepOps.length) {
      const sleepTaps = withPendingSleep(m.sleepTaps, sleepOps);
      m = { ...m, sleepTaps, nights: buildNights(m.oura.days, sleepTaps) };
    }
    if (live.x.length) m = withXMarks(m, live.x);
    const ops = uniqueOps([...suppOps, ...live.ops]);
    if (ops.length || live.x.length) m = { ...m, supps: buildSupps(m, m.supps.list, withPendingSupps(m.supps.log, ops), m.supps.bottles) };
    if (live.changes.length) m = { ...m, supps: { ...m.supps, items: withSuppChanges(m.supps.items, live.changes) } };
    return m;
  }, [model, fastOps, sleepOps, suppOps, drinkOps, checkInOps, live]);

  const value = useMemo<AppCtx>(() => ({
    config,
    setConfig,
    model: shown,
    loading,
    error,
    signedIn,
    pending,
    toastMsg,
    toast,
    signIn: async () => {
      try {
        await signInFirst();
        setSignedIn(true);
        const id = cfg.current.healthSheetId;
        if (id) await load(id);
        else await findSheet();
      } catch (e) {
        setError(message(e));
      }
    },
    signOut: async () => {
      gSignOut();
      dropAfterLogin();
      disconnectDropbox();
      await clearCache();
      setPending(0);
      setFastOps([]);
      setSleepOps([]);
      setSuppOps([]);
      setDrinkOps([]);
      setCheckInOps([]);
      setChanges([]);
      setModel(undefined);
      setSignedIn(false);
    },
    refresh: async () => {
      const id = cfg.current.healthSheetId;
      if (!id) return;
      if (!isSignedIn()) {
        try { await signInFirst(); setSignedIn(true); } catch (e) { setError(message(e)); return; }
      }
      await load(id);
    },
    refreshAll: async () => {
      const id = cfg.current.healthSheetId;
      if (!id) return;
      if (!isSignedIn()) {
        try { await signInFirst(); setSignedIn(true); } catch (e) { setError(message(e)); return; }
      }
      await load(id, { full: true });
    },
    saveLog: async (entry) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      // Signed out or no answer: on this device first, so signing in can't lose it.
      const signedOut = !isSignedIn();
      const r = await saveEntry(config.healthSheetId, model, entry, signedOut);
      clearTouched();
      if (r.queued) {
        setPending(await countPending());
        if (signedOut) void sendQueued(config.healthSheetId);
      }
      // The cells are written; the fresh copy of the sheet follows in the background.
      else if (r.plan.cells.length) void load(config.healthSheetId);
      return r;
    },
    saveSettings: async (v) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'saveSettings', args: [v] });
      await storeSaveSettings(config.healthSheetId, model, v);
      clearTouched();
      void load(config.healthSheetId);
    },
    addField: async (name, c, settings) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn();
      if (!(await addColumn(config.healthSheetId, name, c))) throw new Error('There is another column there by now. Refresh, then add it again.');
      try { if (settings) await storeSaveSettings(config.healthSheetId, model, settings); } finally {
        clearTouched();
        // From the sheet, the headings of long tabs only come along with everything.
        await load(config.healthSheetId, { full: !databaseLeads() });
      }
    },
    addTest: async (t) => {
      if (!config.healthSheetId) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'addTest', args: [t] });
      await storeAddTest(config.healthSheetId, t, model ?? undefined);
      await load(config.healthSheetId);
    },
    addTests: async (ts) => {
      if (!config.healthSheetId) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'addTests', args: [ts] });
      await storeAddTests(config.healthSheetId, ts, model ?? undefined);
      await load(config.healthSheetId);
    },
    setTestStatus: async (t, status) => {
      if (!config.healthSheetId) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'setTestStatus', args: [t, status] });
      await storeSetTestStatus(config.healthSheetId, t, status);
      void load(config.healthSheetId);
    },
    saveFindings: async (recs, quiet) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      if (quiet) {
        if (!isSignedIn() || !navigator.onLine) return;
        await storeSaveFindings(config.healthSheetId, model, recs);
        // Reload so new rows are known and the next save updates them instead of adding them again.
        await load(config.healthSheetId);
        return;
      }
      await tapSignIn();
      await storeSaveFindings(config.healthSheetId, model, recs);
      await load(config.healthSheetId);
    },
    addLabs: async (rows) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'addLabs', args: [rows] });
      await storeAddLabs(config.healthSheetId, model, rows);
      await load(config.healthSheetId);
    },
    saveTargets: async (list, rewards) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'saveTargets', args: [list, rewards] });
      try { await storeSaveTargets(config.healthSheetId, model, list, rewards); } finally {
        clearTouched();
        await load(config.healthSheetId);
      }
    },
    saveCheckIn: async (c) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await queueCheckIn({ c, known: shown?.checkins.find((x) => x.date === c.date) });
      setCheckInOps(await pendingCheckIns());
      if (!navigator.onLine) setPending(await countPending());
      clearTouched();
      void sendQueued(config.healthSheetId);
    },
    saveLevels: async (rows, quiet) => {
      if (!config.healthSheetId || !model || !rows.length) return;
      if (quiet) { if (!isSignedIn() || !navigator.onLine) return; }
      else await tapSignIn();
      await storeAddLevelRows(config.healthSheetId, model, rows);
      await load(config.healthSheetId);
    },
    changes,
    changeCells,
    onDataPage,
    addExLog: async (rows) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'addExLog', args: [rows] });
      await storeAddExLog(config.healthSheetId, model, rows);
      clearTouched();
      // The rows are written; the fresh copy follows in the background (the
      // Exercise page counts what it just saved until then).
      void load(config.healthSheetId);
    },
    saveExperiment: async (e) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'saveExperiment', args: [e] });
      await storeSaveExperiment(config.healthSheetId, model, e);
      await load(config.healthSheetId);
    },
    saveReview: async (r) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'saveReview', args: [r] });
      await storeSaveReview(config.healthSheetId, model, r);
      clearTouched();
      await load(config.healthSheetId);
    },
    addLifeEvent: async (e) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'addLifeEvent', args: [e] });
      await storeAddLifeEvent(config.healthSheetId, model, e);
      await load(config.healthSheetId);
    },
    endLifeEvent: async (e, to) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'endLifeEvent', args: [e, to] });
      await storeEndLifeEvent(config.healthSheetId, model, e, to);
      await load(config.healthSheetId);
    },
    fastOp: async (op) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      // Kept on this device first so the change shows at once, then sent to the
      // sheet in the background (straight away when online and signed in).
      await saveFastOp(config.healthSheetId, model, op, true);
      setFastOps(await pendingFastOps());
      void sendQueued(config.healthSheetId);
    },
    drink: async (op) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await saveDrinkOp(op);
      setDrinkOps(await pendingDrinkOps());
      void sendQueued(config.healthSheetId);
    },
    importDrinks: async (drinks) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn();
      const r = await storeImportDrinks(config.healthSheetId, model, drinks);
      setDrinkOps(await pendingDrinkOps());
      await load(config.healthSheetId);
      return r;
    },
    sleepOp: async (op) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await saveSleepOp(config.healthSheetId, model, op, true);
      setSleepOps(await pendingSleepOps());
      void sendQueued(config.healthSheetId);
    },
    saveSleepTap: async (t, old) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'saveSleepTap', args: [t, old] });
      await storeSaveSleepTap(config.healthSheetId, model, t, old);
      await load(config.healthSheetId);
    },
    supp: async (op, x) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      const date0 = op.kind === 'take' ? op.take.date : op.date;
      const xs = x ? (Array.isArray(x) ? x : [x]) : [];
      const marks = xs.map((m) => ({ date: m.date ?? date0, column: m.column, on: m.on }));
      setLive((l) => ({ ...l, ops: [...l.ops, op], x: [...l.x, ...marks] }));
      try {
      // Always queued on this device first and sent by the one-at-a-time reload,
      // so quick taps never write against an out-of-date copy of the log.
      await saveSuppOp(config.healthSheetId, model, op, true);
      setSuppOps(await pendingSuppOps());
      for (const day of [...new Set(marks.map((m) => m.date))]) {
        const mine = marks.filter((m) => m.date === day);
        const r = await saveEntry(config.healthSheetId, model, { date: day, fields: {}, exercises: {}, supps: Object.fromEntries(mine.map((m) => [m.column, m.on])) }, !isSignedIn());
        if (r.queued) setPending(await countPending());
      }
      await sendQueued(config.healthSheetId, true);
      } finally {
        setLive((l) => ({ ...l, ops: l.ops.filter((o) => o !== op), x: l.x.filter((m) => !marks.includes(m)) }));
      }
    },
    saveSuppSettings: async (changes) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      setLive((l) => ({ ...l, changes: [...l.changes, ...changes] }));
      try {
        await tapSignIn({ name: 'saveSuppSettings', args: [changes] });
        await storeSaveSuppSettings(config.healthSheetId, model, changes);
        await load(config.healthSheetId);
      } finally {
        setLive((l) => ({ ...l, changes: l.changes.filter((c) => !changes.includes(c)) }));
      }
    },
    saveBottle: async (b, old) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'saveBottle', args: [b, old] });
      await storeSaveBottle(config.healthSheetId, model, b, old);
      await load(config.healthSheetId);
    },
    finishBottle: async (b, date) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'finishBottle', args: [b, date] });
      await storeFinishBottle(config.healthSheetId, model, b, date);
      await load(config.healthSheetId);
    },
    saveFast: async (f, old) => {
      if (!config.healthSheetId || !model) throw new Error('Connect your sheet first.');
      await tapSignIn({ name: 'saveFast', args: [f, old] });
      await storeSaveFast(config.healthSheetId, model, f, old);
      await load(config.healthSheetId);
    },
  }), [config, model, shown, loading, error, signedIn, pending, toastMsg, toast, load, changes]);

  // Level starts and step ups found on a fresh load are written to the
  // Exercise levels tab once, quietly, so the record and the next load agree.
  const levelsSent = useRef(new Set<string>());
  useEffect(() => {
    if (!model || Date.now() - model.snapshot.loadedAt > 60_000) return;
    const rows = pendingLevelRows(model.exercise).filter((r) => !levelsSent.current.has(`${r.date}|${r.exercise}|${r.level}|${r.why}`));
    if (!rows.length) return;
    rows.forEach((r) => levelsSent.current.add(`${r.date}|${r.exercise}|${r.level}|${r.why}`));
    value.saveLevels(rows, true).catch(() => {});
  }, [model]);

  // Just back from allowing the Dropbox backup, LifeData's files or the swap with LifeHelper: finish connecting it.
  const [dropbox, setDropbox] = useState(0);
  useEffect(() => {
    void finishDropbox().then((said) => { if (said) { toast(said); setDropbox((n) => n + 1); } });
  }, []);
  // Once a day, a few seconds after the sheet has loaded so it doesn't slow the opening down: the backups of the
  // sheet and of your own database, and then the comparisons of the two, which take the longest.
  useEffect(() => {
    const id = config.healthSheetId;
    if (!id || !model || loading) return;
    const t = setTimeout(async () => {
      if (!navigator.onLine) return;
      if (isSignedIn() && !databaseLeads()) void backUpIfDue(id);
      await backUpDatabaseIfDue();
      // New days reload the app, and this comes round again after that.
      if (isSignedIn() && (await bringInTimeIfDue(id, model))) { void load(id); return; }
      if (isSignedIn() && (await swapIfDue(id, model))) { void load(id); return; }
      if (databaseLeads()) {
        // What you typed in the sheet out of habit shows up here too.
        if (await lookApartIfDue(id)) void load(id);
        return;
      }
      if (!isSignedIn()) return;
      const copies = tabCopies(model.snapshot);
      await compareIfDue(id, copies);
      await checkOwnReadIfDue(id, copies);
    }, 5000);
    return () => clearTimeout(t);
  }, [config.healthSheetId, model, loading, dropbox]);

  // A save that needed the dashboard login first: done now that you're back.
  const replaying = useRef(false);
  useEffect(() => {
    if (!ready || !model || !isSignedIn() || replaying.current) return;
    const kept = takeAfterLogin();
    if (!kept) return;
    replaying.current = true;
    const again = value[kept.name] as (...args: unknown[]) => Promise<unknown>;
    again(...kept.args)
      .then(() => toast('Saved what you entered before the login'))
      .catch((e) => {
        // Only tried again when it was the connection or sign-in, not when the sheet refused it.
        if (stopsAll(e)) keepForAfterLogin(kept);
        setError(`What you entered before the login isn't saved: ${message(e)}`);
      })
      .finally(() => { replaying.current = false; });
  }, [ready, model, signedIn]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
