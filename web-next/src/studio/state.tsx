import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, client } from '@/lib/api';
import { fixHit, reviewDraft, type Hit } from '@/lib/redline';
import { toast } from '@/lib/toast';
import type { Issue, OwnerShop, Status } from '@/lib/schemas';
import { downscale, liveWarnings, namedIndex, previewShop, readAsBase64, toSavePayload } from './helpers';

/* 开店台的状态机：说三句话 → 核对店铺 → 上线分享。
   步骤、计时、按钮可用性都从这一份状态推出来，不再靠零散的 hidden 类。 */

export type Step = 'say' | 'check' | 'done';
export type View = 'open' | 'mine' | 'decor';
export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface ArtStatus {
  text: string;
  bad: boolean;
  busy: boolean;
}

export interface StudioState {
  view: View;
  step: Step;
  sentences: string[];
  useAI: boolean;
  /** 从说第一句开始计时；编辑已有店铺时不算 */
  startedAt: number | null;
  /** 正在编辑的草稿（表单受控值） */
  draft: OwnerShop | null;
  /** 后端最近一次返回的同一家店（红线、溯源、派生字段来自这里） */
  server: OwnerShop | null;
  editing: boolean;
  generating: '' | 'draft' | 'import';
  genError: string;
  confirmed: boolean;
  art: ArtStatus | null;
  dirty: boolean;
  /** 每次编辑 +1；保存时带着它对账，避免「存的过程中又改了」被漏存 */
  version: number;
  save: SaveState;
  publishing: boolean;
  decor: OwnerShop | null;
}

const initial: StudioState = {
  view: 'open',
  step: 'say',
  sentences: ['', '', ''],
  useAI: true,
  startedAt: null,
  draft: null,
  server: null,
  editing: false,
  generating: '',
  genError: '',
  confirmed: false,
  art: null,
  dirty: false,
  version: 0,
  save: 'idle',
  publishing: false,
  decor: null,
};

export type Action =
  | { type: 'view'; view: View }
  | { type: 'sentence'; index: number; value: string }
  | { type: 'useAI'; value: boolean }
  | { type: 'start' }
  | { type: 'generating'; kind: 'draft' | 'import' }
  | { type: 'genError'; message: string }
  | { type: 'openCheck'; shop: OwnerShop; editing: boolean; sentences?: string[] }
  | { type: 'updateDraft'; updater: (d: OwnerShop) => OwnerShop }
  | { type: 'saved'; shop: OwnerShop; version: number }
  | { type: 'saving'; value: SaveState }
  | { type: 'replaceDraft'; shop: OwnerShop }
  | { type: 'confirm'; value: boolean }
  | { type: 'art'; status: ArtStatus | null }
  | { type: 'publishing'; value: boolean }
  | { type: 'published'; shop: OwnerShop }
  | { type: 'serverBlocks'; blocks: Issue[] }
  | { type: 'again' }
  | { type: 'decor'; shop: OwnerShop }
  | { type: 'decorPatch'; patch: Partial<OwnerShop> };

function reducer(state: StudioState, action: Action): StudioState {
  switch (action.type) {
    case 'view':
      return { ...state, view: action.view };
    case 'sentence': {
      const sentences = [...state.sentences];
      sentences[action.index] = action.value;
      return { ...state, sentences };
    }
    case 'useAI':
      return { ...state, useAI: action.value };
    case 'start':
      return state.startedAt || state.editing ? state : { ...state, startedAt: Date.now() };
    case 'generating':
      return { ...state, generating: action.kind, genError: '' };
    case 'genError':
      return { ...state, generating: '', genError: action.message };
    case 'openCheck':
      return {
        ...state,
        view: 'open',
        step: 'check',
        draft: action.shop,
        server: action.shop,
        editing: action.editing,
        sentences: action.sentences ?? state.sentences,
        startedAt: action.editing ? null : state.startedAt,
        generating: '',
        genError: '',
        confirmed: false,
        art: null,
        dirty: false,
        save: 'idle',
        publishing: false,
      };
    case 'updateDraft':
      return state.draft ? { ...state, draft: action.updater(state.draft), dirty: true, version: state.version + 1 } : state;
    case 'saved':
      return { ...state, server: action.shop, dirty: state.version !== action.version, save: 'saved' };
    case 'saving':
      return { ...state, save: action.value };
    case 'replaceDraft':
      return { ...state, draft: action.shop, server: action.shop, dirty: false, save: 'saved' };
    case 'confirm':
      return { ...state, confirmed: action.value };
    case 'art':
      return { ...state, art: action.status };
    case 'publishing':
      return { ...state, publishing: action.value };
    case 'published':
      return {
        ...state,
        draft: action.shop,
        server: action.shop,
        step: 'done',
        confirmed: false,
        dirty: false,
        save: 'saved',
        publishing: false,
      };
    case 'serverBlocks':
      return state.server ? { ...state, server: { ...state.server, blocks: action.blocks }, publishing: false } : state;
    case 'again':
      return { ...initial, useAI: state.useAI };
    case 'decor':
      return { ...state, decor: action.shop };
    case 'decorPatch':
      return state.decor ? { ...state, decor: { ...state.decor, ...action.patch } } : state;
    default:
      return state;
  }
}

export interface StudioContextValue {
  state: StudioState;
  dispatch: Dispatch<Action>;
  /** 已经过的毫秒数（只在计时中更新） */
  elapsed: number;
  /** 草稿里当前的夸大说法（实时） */
  hits: Hit[];
  /** 还没填全的地方 */
  warnings: string[];
  /** 手机预览用的店铺 */
  preview: OwnerShop | null;
  generateDraft: () => Promise<void>;
  generateFromFiles: (files: FileList | File[]) => Promise<void>;
  saveNow: () => Promise<OwnerShop | null>;
  publish: () => Promise<void>;
  applyFix: (hit: Hit) => void;
  artAll: () => Promise<void>;
  artOne: (row: number) => void;
  photoOne: (row: number, file: File) => Promise<void>;
  openShop: (id: string) => Promise<void>;
  openDecor: (id: string) => Promise<void>;
  saveDecor: () => Promise<void>;
}

const StudioContext = createContext<StudioContextValue | null>(null);

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export function StudioProvider({ status, children }: { status: Status | undefined; children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const qc = useQueryClient();
  const stateRef = useRef(state);
  stateRef.current = state;
  const draftRef = useRef<OwnerShop | null>(null);
  draftRef.current = state.draft;
  const saveTimer = useRef<number | undefined>(undefined);

  /* 没配云端模型时，「用云端 AI 整理」默认关掉 */
  useEffect(() => {
    if (status && !status.ai.configured) dispatch({ type: 'useAI', value: false });
  }, [status]);

  /* 开店计时 */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!state.startedAt || state.step === 'done') return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [state.startedAt, state.step]);
  const elapsed = state.startedAt ? now - state.startedAt : 0;

  /* 换步骤、换页面时回到顶部 */
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [state.step, state.view]);

  const saveNow = useCallback(async (): Promise<OwnerShop | null> => {
    const d = draftRef.current;
    if (!d) return null;
    window.clearTimeout(saveTimer.current);
    const version = stateRef.current.version;
    dispatch({ type: 'saving', value: 'saving' });
    try {
      const saved = await client.save(d.id, toSavePayload(d));
      dispatch({ type: 'saved', shop: saved, version });
      return saved;
    } catch (e) {
      dispatch({ type: 'saving', value: 'error' });
      toast(message(e, '保存失败'), true);
      throw e;
    }
  }, []);

  /* 自动保存：草稿改了 0.7 秒后存一次 */
  useEffect(() => {
    if (state.step !== 'check' || !state.dirty || !state.draft) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void saveNow().catch(() => {});
    }, 700);
    return () => window.clearTimeout(saveTimer.current);
  }, [state.draft, state.dirty, state.step, saveNow]);

  const generateDraft = useCallback(async () => {
    const sentences = stateRef.current.sentences.map((s) => s.trim());
    if (!sentences.some(Boolean)) {
      toast('先说一句话吧', true);
      document.getElementById('say-0')?.focus();
      return;
    }
    dispatch({ type: 'start' });
    dispatch({ type: 'generating', kind: 'draft' });
    try {
      const shop = await client.draft(sentences, stateRef.current.startedAt, stateRef.current.useAI);
      dispatch({ type: 'openCheck', shop, editing: false });
      void qc.invalidateQueries({ queryKey: ['mine'] });
    } catch (e) {
      dispatch({ type: 'genError', message: message(e, '生成失败，请再试一次') });
    }
  }, [qc]);

  const generateFromFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).slice(0, 8);
    if (!files.length) return;
    dispatch({ type: 'start' });
    dispatch({ type: 'generating', kind: 'import' });
    try {
      const payload = await Promise.all(files.map(async (f) => ({ name: f.name, data: await readAsBase64(f) })));
      const shop = await client.importFiles(payload, stateRef.current.startedAt, stateRef.current.useAI);
      dispatch({ type: 'openCheck', shop, editing: false, sentences: shop.sentences.slice(0, 3) });
      void qc.invalidateQueries({ queryKey: ['mine'] });
      const imp = shop.import;
      toast('已从「' + (imp?.files ?? []).map((x) => x.name).join('、') + '」整理出店铺草稿，请核对');
      if (imp?.skipped.length) {
        toast(`有 ${imp.skipped.length} 个文件没读出来：` + imp.skipped.map((x) => x.name).join('、'), true);
      }
    } catch (e) {
      dispatch({ type: 'genError', message: message(e, '导入失败，请换一份资料再试') });
    }
  }, [qc]);

  const publish = useCallback(async () => {
    const d = draftRef.current;
    if (!d) return;
    dispatch({ type: 'publishing', value: true });
    try {
      await client.save(d.id, toSavePayload(d)); // 先把正在编辑的内容存好，上线复查才是最新版本
      const published = await client.publish(d.id);
      dispatch({ type: 'published', shop: published });
      void qc.invalidateQueries({ queryKey: ['mine'] });
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.data.blocks)) dispatch({ type: 'serverBlocks', blocks: e.data.blocks as Issue[] });
      dispatch({ type: 'publishing', value: false });
      dispatch({ type: 'saving', value: 'error' });
      toast(message(e, '上线失败'), true);
    }
  }, [qc]);

  const applyFix = useCallback((hit: Hit) => {
    const d = draftRef.current;
    if (!d) return;
    const fixed = fixHit(d, hit);
    if (!fixed) {
      toast('这一处没法自动改，请自己改写', true);
      return;
    }
    dispatch({ type: 'updateDraft', updater: () => fixed });
    toast(hit.kind === 'name' ? '已去掉那个词' : '已删掉这处说法');
  }, []);

  const runArt = useCallback(
    async (targets?: number[], banner = true) => {
      const d = draftRef.current;
      if (!d) return;
      const n = (targets ? targets.length : d.products.filter((p) => p.name.trim()).length) + (banner ? 1 : 0);
      dispatch({
        type: 'art',
        status: { text: `AI 正在画 ${n} 张图（${banner ? '店招和' : ''}商品示意图），大约 15–30 秒…`, bad: false, busy: true },
      });
      try {
        await saveNow();
        const shop = await client.art(d.id, targets, banner);
        dispatch({ type: 'replaceDraft', shop });
        const a = shop.art;
        const fail = a?.failed.length ? `，${a.failed.length} 张没画成（${a.failed[0].error}）` : '';
        dispatch({
          type: 'art',
          status: {
            text: `画好了 ${a?.generated ?? 0} 张${fail} · ${a?.model ?? ''} · ${Math.round((a?.ms ?? 0) / 1000)} 秒。图上会标「AI 示意图」，以实物为准。`,
            bad: !a?.generated,
            busy: false,
          },
        });
      } catch (e) {
        dispatch({ type: 'art', status: { text: message(e, '配图失败'), bad: true, busy: false } });
      }
    },
    [saveNow],
  );

  const artAll = useCallback(() => runArt(undefined, true), [runArt]);

  const artOne = useCallback(
    (row: number) => {
      const d = draftRef.current;
      if (!d) return;
      const i = namedIndex(d.products, row);
      if (i < 0) {
        toast('先填商品名', true);
        return;
      }
      void runArt([i], false);
    },
    [runArt],
  );

  const photoOne = useCallback(
    async (row: number, file: File) => {
      const d = draftRef.current;
      if (!d) return;
      const i = namedIndex(d.products, row);
      if (i < 0) {
        toast('先填商品名', true);
        return;
      }
      try {
        const dataUrl = await downscale(file, 1000);
        await saveNow();
        const shop = await client.photo(d.id, i, dataUrl);
        dispatch({ type: 'replaceDraft', shop });
        toast('实拍照片已换上');
      } catch (e) {
        toast(message(e, '换照片失败'), true);
      }
    },
    [saveNow],
  );

  const openShop = useCallback(async (id: string) => {
    try {
      dispatch({ type: 'openCheck', shop: await client.shopOwner(id), editing: true });
    } catch (e) {
      toast(message(e, '打不开这家店'), true);
    }
  }, []);

  const openDecor = useCallback(async (id: string) => {
    try {
      const shop = await client.shopOwner(id);
      dispatch({ type: 'decor', shop });
      dispatch({ type: 'view', view: 'decor' });
    } catch (e) {
      toast(message(e, '打不开这家店'), true);
    }
  }, []);

  const saveDecor = useCallback(async () => {
    const s = stateRef.current.decor;
    if (!s) return;
    const items = (s.layout ?? []).filter((b) => !b.off);
    const layout = items.map((b) => (b.type === 'text' ? { type: 'text', text: (b.text ?? '').trim() } : { type: b.type }));
    const wantedText = items.some((b) => b.type === 'text' && (b.text ?? '').trim());
    try {
      const saved = await client.saveLayout(s.id, layout, s.themeOverride ?? {});
      const knowledge = (s.knowledge ?? []).map((k) => ({ q: k.q.trim(), a: k.a.trim() })).filter((k) => k.q && k.a);
      const after = await client.saveKnowledge(s.id, knowledge);
      dispatch({ type: 'decor', shop: after });
      if (stateRef.current.draft?.id === s.id) dispatch({ type: 'replaceDraft', shop: after });
      void qc.invalidateQueries({ queryKey: ['mine'] });
      if (wantedText && !saved.layout.some((b) => b.type === 'text')) toast('自定义文字里有夸大说法，已被拦下', true);
      else toast('装修已保存，店铺页已更新');
    } catch (e) {
      toast(message(e, '装修保存失败'), true);
    }
  }, [qc]);

  const hits = useMemo(() => (state.draft ? reviewDraft(state.draft) : []), [state.draft]);
  const warnings = useMemo(() => (state.draft ? liveWarnings(state.draft) : []), [state.draft]);
  const preview = useMemo(() => (state.draft ? previewShop(state.draft, state.server) : null), [state.draft, state.server]);

  const value = useMemo<StudioContextValue>(
    () => ({
      state,
      dispatch,
      elapsed,
      hits,
      warnings,
      preview,
      generateDraft,
      generateFromFiles,
      saveNow,
      publish,
      applyFix,
      artAll,
      artOne,
      photoOne,
      openShop,
      openDecor,
      saveDecor,
    }),
    [
      state,
      elapsed,
      hits,
      warnings,
      preview,
      generateDraft,
      generateFromFiles,
      saveNow,
      publish,
      applyFix,
      artAll,
      artOne,
      photoOne,
      openShop,
      openDecor,
      saveDecor,
    ],
  );

  return <StudioContext value={value}>{children}</StudioContext>;
}

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error('useStudio 必须在 StudioProvider 里使用');
  return ctx;
}

/** 常用的小工具：改草稿 */
export function useDraft() {
  const { state, dispatch } = useStudio();
  const draft = state.draft;
  const update = useCallback(
    (updater: (d: OwnerShop) => OwnerShop) => dispatch({ type: 'updateDraft', updater }),
    [dispatch],
  );
  return { draft, update };
}
