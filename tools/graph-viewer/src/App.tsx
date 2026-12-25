import {
  faArrowUpRightFromSquare,
  faCopy,
  faCrosshairs,
  faFileCirclePlus,
  faFileLines,
  faFolderOpen,
  faFolderPlus,
  faPaste,
  faPen,
  faTrashCan,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ContextMenu, type MenuAnchor, type MenuItem } from './components/ContextMenu.js';
import type { VaultAction, VaultControls } from './desktop-api.js';
import { type ExplorerTarget, FileExplorer, type PendingEntry } from './components/FileExplorer.js';
import { GraphCanvas, type GraphMemory } from './components/GraphCanvas.js';
import { Graph3DView } from './components/Graph3DView.js';
import { GraphLegend } from './components/GraphLegend.js';
import { GraphViewToggle } from './components/GraphViewToggle.js';
import { LayoutControls } from './components/LayoutControls.js';
import { LeftoverNotice } from './components/LeftoverNotice.js';
import { Icon } from './components/Icon.js';
import { NoteContent } from './components/NoteContent.js';
import { type EdgeSelection, InfoPanel, type Selection } from './components/InfoPanel.js';
import { Sidebar, SidebarRail } from './components/Sidebar.js';
import { Splitter } from './components/Splitter.js';
import { TagBrowser } from './components/TagBrowser.js';
import { ActiveTagChip } from './components/TagChips.js';
import { clampedThreshold, TagLayerControls } from './components/TagLayerControls.js';
import { Toolbar } from './components/Toolbar.js';
import {
  clickOpensNote,
  fittedWidths,
  launchLayout,
  type Layout,
  loadLayout,
  noteOpeningLayout,
  requestedLayout,
  sideColumnShown,
  storedLayout,
  storeLayout,
  withDetailsHeight,
  withExplorerWidth,
  withGraphWidth,
} from './layout.js';
import {
  reconcileClipboard,
  renameClipboard,
  resolveExplorerShortcut,
} from './explorer-clipboard.js';
import { type EntryKind, folderOf, newEntryPath } from './new-entry.js';
import type {
  ExternalChange,
  Leftover,
  NoteContent as NoteData,
  NoteCreateResult,
  NoteSource,
} from './note-source.js';
import { INITIAL_SESSION, isDirty, type Navigation, noteSession } from './note-session.js';
import { emptyGraph3DMemory, type Graph3DMemory, type View, webglAvailable } from './graph-3d.js';
import { browserStorage, load2D, load3D, store2D, store3D } from './layout-store.js';
import type { GraphSnapshot } from './snapshot.js';
import { tagIndex } from './tags.js';
import { handleOpenRequest, mayLeaveVault } from './vault-switch.js';
import { type LaunchView, latestRequest, type OpenRequest } from './open-request.js';
import { followDisk, overwrite, renameBlocker, restore } from './conflict-actions.js';
import { type View3DFailure, view3DUnavailable, type WebGL2Status } from './webgl-status.js';

const SAVE_KEY = 's';
const REVEAL_LABEL =
  typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)
    ? 'Reveal in Finder'
    : 'Show in folder';

export interface VaultSwitching {
  controls: VaultControls;
  onChange: (snapshot: GraphSnapshot | null, view?: LaunchView | null) => void;
}

function editingLayout(current: Layout): Layout {
  return {
    ...current,
    explorerOpen: true,
    sidebarTab: 'files',
    graphMode: current.graphMode === 'graph' ? 'split' : current.graphMode,
  };
}

export function App({
  snapshot: initial,
  source,
  initialLayout,
  initialNote,
  requestedView = null,
  vault: switching,
  webgl2Status,
}: {
  snapshot: GraphSnapshot;
  source: NoteSource;
  initialLayout?: Layout;
  initialNote?: NoteData | undefined;
  requestedView?: LaunchView | null;
  vault?: VaultSwitching;
  webgl2Status?: () => Promise<WebGL2Status>;
}) {
  const [snapshot, setSnapshot] = useState(initial);
  const [session, dispatch] = useReducer(noteSession, INITIAL_SESSION, (state) =>
    initialNote ? noteSession(state, { type: 'created', note: initialNote }) : state,
  );
  const [opening] = useState(() => {
    const current = initialLayout ?? loadLayout();
    return launchLayout(initialNote ? editingLayout(current) : current, requestedView);
  });
  const [layout, setLayout] = useState<Layout>(opening.layout);
  const storedMode = useRef(opening.storedMode);
  const [windowWidth, setWindowWidth] = useState(() =>
    typeof window === 'undefined' ? Number.POSITIVE_INFINITY : window.innerWidth,
  );
  const [fitRequest, setFitRequest] = useState(0);
  const vault = snapshot.vaultId ?? snapshot.vaultName;
  const [storage] = useState(browserStorage);
  const [saved3d] = useState(() => load3D(storage, vault));
  const memory = useRef<GraphMemory>({ positions: load2D(storage, vault), viewport: null });
  const [view, setView] = useState<View>('2d');
  const [failure3d, setFailure3d] = useState<View3DFailure | null>(null);
  const [notice3d, setNotice3d] = useState(false);
  const webgl = useMemo(() => typeof document !== 'undefined' && webglAvailable(), []);
  const [graphics, setGraphics] = useState<WebGL2Status | null>(null);
  useEffect(() => {
    if (webgl || webgl2Status === undefined) {
      return undefined;
    }
    let current = true;
    webgl2Status().then(
      (status) => current && setGraphics(status),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [webgl, webgl2Status]);
  const unavailable3d = view3DUnavailable(webgl, graphics, failure3d);
  const memory3d = useRef<Graph3DMemory>({
    ...emptyGraph3DMemory(),
    positions: saved3d.positions,
  });
  const [pinned3d, setPinned3d] = useState<ReadonlySet<string>>(saved3d.pinned);
  const pinnedRef = useRef(pinned3d);
  pinnedRef.current = pinned3d;
  const [resetRequest, setResetRequest] = useState(0);
  const persist2d = useCallback(
    () => store2D(storage, vault, memory.current.positions),
    [storage, vault],
  );
  const persist3d = useCallback(
    () =>
      store3D(storage, vault, {
        positions: memory3d.current.positions,
        pinned: new Set(pinnedRef.current),
      }),
    [storage, vault],
  );
  useEffect(persist3d, [pinned3d, persist3d]);
  const pin3d = useCallback(
    (id: string) =>
      setPinned3d((current) => (current.has(id) ? current : new Set([...current, id]))),
    [],
  );
  const fail3d = useCallback((failure: View3DFailure) => {
    setView('2d');
    setFailure3d((current) => current ?? failure);
    setNotice3d(true);
  }, []);
  const failStart3d = useCallback(() => fail3d('start'), [fail3d]);
  const lose3d = useCallback(() => fail3d('lost'), [fail3d]);
  const notesById = useMemo(
    () => new Map(snapshot.notes.map((note) => [note.id, note])),
    [snapshot],
  );
  const isEmpty = snapshot.notes.length === 0;
  const { panel, selectedId } = session;
  const mode = layout.graphMode;
  const navigate = useCallback(
    (navigation: Navigation) => dispatch({ type: 'navigate', navigation }),
    [],
  );
  const open = useCallback((id: string) => navigate({ kind: 'open', id }), [navigate]);
  const [selectedEdge, setSelectedEdge] = useState<EdgeSelection | null>(null);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [tagLayer, setTagLayer] = useState(false);
  const [tagThresholdChoice, setTagThreshold] = useState(1);
  const maxSharedTags = useMemo(
    () =>
      snapshot.tagRelations.relations.reduce(
        (max, { sharedTags }) => Math.max(max, sharedTags.length),
        1,
      ),
    [snapshot],
  );
  const tagThreshold = clampedThreshold(tagThresholdChoice, maxSharedTags);
  useEffect(() => {
    setTagThreshold((choice) => clampedThreshold(choice, maxSharedTags));
  }, [maxSharedTags]);
  const drawnTagRelations = useMemo(
    () =>
      tagLayer
        ? snapshot.tagRelations.relations.filter(
            ({ sharedTags }) => sharedTags.length >= tagThreshold,
          )
        : [],
    [snapshot, tagLayer, tagThreshold],
  );
  const tagRelatedCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { notes } of snapshot.tagRelations.relations) {
      for (const id of notes) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  }, [snapshot]);
  const tags = useMemo(() => tagIndex(snapshot.notes), [snapshot]);
  const activeEntry = tags.find((entry) => entry.tag === activeTag);
  const matching = useMemo(
    () => (activeEntry === undefined ? null : new Set(activeEntry.noteIds)),
    [activeEntry],
  );
  const toggleTagFromNote = (tag: string) => {
    if (tag === activeTag) {
      setActiveTag(null);
      return;
    }
    setActiveTag(tag);
    setLayout((current) => ({ ...current, explorerOpen: true, sidebarTab: 'tags' }));
  };
  const [graphNodeId, setGraphNodeId] = useState<string | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const selectInGraph = useCallback((id: string) => {
    setSelectedEdge(null);
    setGraphNodeId(id);
  }, []);
  const openInWorkspace = useCallback(
    (id: string) => {
      setSelectedEdge(null);
      setGraphNodeId(id);
      setLayout((current) => noteOpeningLayout(current, storedMode.current));
      open(id);
    },
    [open],
  );
  const tapNode = useCallback(
    (id: string) => (clickOpensNote(modeRef.current) ? openInWorkspace(id) : selectInGraph(id)),
    [selectInGraph, openInWorkspace],
  );
  const clearGraphSelection = useCallback(() => {
    setSelectedEdge(null);
    setGraphNodeId(null);
  }, []);
  const [folders, setFolders] = useState<readonly string[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [pendingEntry, setPendingEntry] = useState<PendingEntry | null>(null);
  const canCreate = source.createNote !== undefined && source.createFolder !== undefined;
  useEffect(() => {
    source.listFolders?.().then(setFolders, () => setFolders([]));
  }, [source]);
  const [leftovers, setLeftovers] = useState<readonly Leftover[]>([]);
  const [leftoverMessage, setLeftoverMessage] = useState<string | null>(null);
  const [leftoversHidden, setLeftoversHidden] = useState(false);
  const [recovering, setRecovering] = useState(false);
  useEffect(() => {
    source.listLeftovers?.().then(setLeftovers, () => setLeftovers([]));
  }, [source]);
  const recover = (path: string) => {
    if (source.recoverLeftover === undefined || recovering) {
      return;
    }
    setRecovering(true);
    source.recoverLeftover(path).then(
      (result) => {
        setRecovering(false);
        if (!result.ok) {
          setLeftoverMessage(result.message);
          return;
        }
        setSnapshot(result.snapshot);
        setFolders(result.folders);
        setLeftovers(result.leftovers);
        setLeftoverMessage(`Restored ${path} as ${result.note.id}`);
        open(result.note.id);
      },
      (error: unknown) => {
        setRecovering(false);
        setLeftoverMessage(String(error));
      },
    );
  };
  const canGoBack = session.history.length > 0 || selectedId !== null || graphNodeId !== null;
  const goBack = () => {
    if (session.history.length === 0) {
      clearGraphSelection();
    }
    navigate({ kind: 'back' });
  };
  const openFromList = (id: string) => {
    setSelectedFolder(null);
    return clickOpensNote(mode) ? open(id) : selectInGraph(id);
  };
  const startEntry = (kind: EntryKind, at?: string) => {
    const folder = at ?? selectedFolder ?? (selectedId === null ? '' : folderOf(selectedId));
    setLayout((current) => ({ ...current, explorerOpen: true, sidebarTab: 'files' }));
    setPendingEntry({ kind, folder, error: null, busy: false });
  };
  const renameEntry = (id: string, name: string) => {
    if (source.renameNote === undefined) {
      return;
    }
    const blocker = renameBlocker(id, selectedNote === null ? null : { note: selectedNote, dirty });
    if (blocker !== null) {
      failEntry(blocker);
      return;
    }
    const checked = newEntryPath('note', folderOf(id), name);
    if (!checked.ok) {
      failEntry(checked.message);
      return;
    }
    if (checked.path === id) {
      setPendingEntry(null);
      return;
    }
    setPendingEntry((current) => (current === null ? null : { ...current, busy: true }));
    source.renameNote(id, name).then(
      (result) => {
        if (!result.ok) {
          failEntry(result.message);
          return;
        }
        setPendingEntry(null);
        setSnapshot(result.snapshot);
        setCopiedNoteId((current) => renameClipboard(current, result.from, result.note.id));
        dispatch({ type: 'renamed', from: result.from, note: result.note });
      },
      (error: unknown) => failEntry(String(error)),
    );
  };
  const [explorerMenu, setExplorerMenu] = useState<{
    target: ExplorerTarget;
    anchor: MenuAnchor;
  } | null>(null);
  const closeExplorerMenu = useCallback(() => setExplorerMenu(null), []);
  const reveal = source.revealPath;
  const revealItem = (path: string): MenuItem[] =>
    reveal === undefined
      ? []
      : [
          {
            label: REVEAL_LABEL,
            icon: faArrowUpRightFromSquare,
            onSelect: () => void reveal(path),
          },
        ];
  const deleteEntry = async (path: string) => {
    if (source.deleteEntry === undefined) {
      return;
    }
    const inside = (id: string) => id === path || id.startsWith(`${path}/`);
    if (dirty && selectedId !== null && inside(selectedId)) {
      const confirm = switching?.controls.confirmUnsaved;
      if (confirm === undefined || !(await mayLeaveVault(true, () => confirm(), saveNow))) {
        return;
      }
    }
    const result = await source.deleteEntry(path);
    if (!result.ok) {
      return;
    }
    setSnapshot(result.snapshot);
    setFolders(result.folders);
    setSelectedFolder((current) => (current !== null && inside(current) ? null : current));
    dispatch({ type: 'removed', ids: result.deleted });
  };
  const deleteItem = (path: string): MenuItem[] =>
    source.deleteEntry === undefined
      ? []
      : [{ label: 'Delete', icon: faTrashCan, onSelect: () => void deleteEntry(path) }];
  const creationItems = (folder: string): MenuItem[] =>
    canCreate
      ? [
          {
            label: 'New note',
            icon: faFileCirclePlus,
            onSelect: () => startEntry('note', folder),
          },
          {
            label: 'New folder',
            icon: faFolderPlus,
            onSelect: () => startEntry('folder', folder),
          },
        ]
      : [];
  const explorerItems = (target: ExplorerTarget): MenuItem[] => {
    const pasteItem = (folder: string): MenuItem[] =>
      source.duplicateNote === undefined
        ? []
        : [
            {
              label: 'Paste',
              icon: faPaste,
              disabled: copiedNoteId === null,
              onSelect: () => {
                if (copiedNoteId !== null) {
                  void duplicate(copiedNoteId, false, folder);
                }
              },
            },
          ];
    switch (target.kind) {
      case 'root':
        return [...creationItems(''), ...pasteItem('')];
      case 'folder':
        return [
          ...creationItems(target.path),
          ...pasteItem(target.path),
          ...revealItem(target.path),
          ...deleteItem(target.path),
        ];
      case 'note': {
        const { id } = target;
        return [
          { label: 'Open note', icon: faFileLines, onSelect: () => openFromList(id) },
          ...revealItem(id),
          ...(source.renameNote === undefined
            ? []
            : [
                {
                  label: 'Rename',
                  icon: faPen,
                  onSelect: () =>
                    setPendingEntry({
                      kind: 'note' as const,
                      folder: folderOf(id),
                      error: null,
                      busy: false,
                      renaming: id,
                    }),
                },
              ]),
          ...(source.duplicateNote
            ? [
                { label: 'Duplicate', icon: faCopy, onSelect: () => void duplicate(id) },
                { label: 'Copy', icon: faCopy, onSelect: () => setCopiedNoteId(id) },
                ...pasteItem(folderOf(id)),
              ]
            : []),
          ...deleteItem(id),
        ];
      }
    }
  };
  const showCreated = (result: Extract<NoteCreateResult, { ok: true }>) => {
    setPendingEntry(null);
    setSnapshot(result.snapshot);
    setFolders(result.folders);
    setSelectedFolder(null);
    setLayout(editingLayout);
    dispatch({ type: 'created', note: result.note });
  };
  const failEntry = (message: string) =>
    setPendingEntry((current) =>
      current === null ? null : { ...current, error: message, busy: false },
    );
  const createEntry = (name: string) => {
    if (pendingEntry === null || pendingEntry.busy) {
      return;
    }
    if (pendingEntry.renaming !== undefined) {
      renameEntry(pendingEntry.renaming, name);
      return;
    }
    const { kind, folder } = pendingEntry;
    const checked = newEntryPath(kind, folder, name);
    if (!checked.ok) {
      failEntry(checked.message);
      return;
    }
    setPendingEntry({ ...pendingEntry, error: null, busy: true });
    if (kind === 'note' && source.createNote !== undefined) {
      source.createNote(folder, name).then(
        (result) => {
          if (!result.ok) {
            failEntry(result.message);
            return;
          }
          showCreated(result);
        },
        (error: unknown) => failEntry(String(error)),
      );
    } else if (kind === 'folder' && source.createFolder !== undefined) {
      source.createFolder(folder, name).then(
        (result) => {
          if (!result.ok) {
            failEntry(result.message);
            return;
          }
          setPendingEntry(null);
          setFolders(result.folders);
          setSelectedFolder(result.path);
        },
        (error: unknown) => failEntry(String(error)),
      );
    }
  };

  useEffect(() => {
    setGraphNodeId(selectedId);
  }, [selectedId]);
  useEffect(() => setSelectedEdge(null), [selectedId, snapshot]);
  useEffect(() => {
    if (!tagLayer) {
      setSelectedEdge((edge) => (edge?.sharedTags === undefined ? edge : null));
    }
  }, [tagLayer]);
  useEffect(() => {
    if (graphNodeId !== null && !notesById.has(graphNodeId)) {
      setGraphNodeId(null);
    }
  }, [graphNodeId, notesById]);
  useEffect(() => {
    if (activeTag !== null && activeEntry === undefined) {
      setActiveTag(null);
    }
  }, [activeTag, activeEntry]);
  useEffect(() => {
    const stored = storedLayout(layout, storedMode.current);
    storedMode.current = stored.storedMode;
    storeLayout(stored.layout);
  }, [layout]);
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const loadingId = panel.kind === 'loading' ? panel.id : null;
  useEffect(() => {
    if (loadingId === null) {
      return;
    }
    source.readNote(loadingId).then(
      (result) => dispatch({ type: 'loaded', id: loadingId, result }),
      (error: unknown) =>
        dispatch({ type: 'loaded', id: loadingId, result: { ok: false, message: String(error) } }),
    );
  }, [loadingId, source]);

  const dirty = isDirty(panel);
  useEffect(() => {
    if (!dirty) {
      return undefined;
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const conflictContext = { source, dispatch, onSnapshot: setSnapshot };
  const save = () => {
    if (
      panel.kind !== 'editing' ||
      panel.saving ||
      !dirty ||
      panel.conflict !== undefined ||
      source.saveNote === undefined
    ) {
      return;
    }
    const { id } = panel.note;
    dispatch({ type: 'saveStarted' });
    source.saveNote(id, panel.text, panel.note.baseline).then(
      (result) => {
        if (result.ok) {
          setSnapshot(result.snapshot);
          dispatch({ type: 'saved', note: result.note, view: true });
        } else {
          dispatch({ type: 'saveFailed', message: result.message, baseline: result.baseline });
          if (result.conflict !== undefined) {
            void followDisk(conflictContext, id);
          }
        }
      },
      (error: unknown) => dispatch({ type: 'saveFailed', message: String(error) }),
    );
  };
  const saveNow = async (): Promise<boolean> => {
    if (panel.kind !== 'editing' || source.saveNote === undefined) {
      return true;
    }
    if (panel.conflict !== undefined) {
      return false;
    }
    dispatch({ type: 'saveStarted' });
    try {
      const result = await source.saveNote(panel.note.id, panel.text, panel.note.baseline);
      if (result.ok) {
        setSnapshot(result.snapshot);
        dispatch({ type: 'saved', note: result.note });
        return true;
      }
      dispatch({ type: 'saveFailed', message: result.message, baseline: result.baseline });
      if (result.conflict !== undefined) {
        await followDisk(conflictContext, panel.note.id);
      }
    } catch (error) {
      dispatch({ type: 'saveFailed', message: String(error) });
    }
    return false;
  };
  const [vaultMenu, setVaultMenu] = useState<MenuAnchor | null>(null);
  const closeVaultMenu = useCallback(() => setVaultMenu(null), []);
  const vaultBusy = useRef(false);
  const vaultLeft = useRef(false);
  const [openRequests] = useState(() => latestRequest<OpenRequest>());
  const latestOpenRequest = useRef<(request: OpenRequest) => Promise<void>>(async () => undefined);
  const finishVaultTask = () => {
    vaultBusy.current = false;
    openRequests.drain((request) => void latestOpenRequest.current(request));
  };
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);
  const [duplicateRequest, setDuplicateRequest] = useState<{
    id: string;
    folder?: string;
  } | null>(null);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);
  useEffect(() => {
    setCopiedNoteId(null);
  }, [snapshot.vaultId]);
  useEffect(() => {
    setCopiedNoteId((current) => reconcileClipboard(current, notesById));
  }, [notesById]);
  useEffect(() => {
    setDuplicateRequest(null);
    setDuplicateError(null);
  }, [selectedId]);
  const duplicate = async (id: string, saveFirst = false, targetFolder?: string) => {
    if (
      !source.duplicateNote ||
      vaultBusy.current ||
      pendingEntry?.busy ||
      session.pending ||
      (panel.kind === 'editing' && panel.saving)
    )
      return;
    setDuplicateError(null);
    if (dirty && !saveFirst) {
      setDuplicateRequest(targetFolder === undefined ? { id } : { id, folder: targetFolder });
      return;
    }
    setDuplicateRequest(null);
    vaultBusy.current = true;
    try {
      if (dirty && !(await saveNow())) {
        setDuplicateError('Resolve the save error before duplicating.');
        return;
      }
      const result = await source.duplicateNote(id, targetFolder);
      if (result.ok) showCreated(result);
      else setDuplicateError(result.message);
    } catch (error) {
      setDuplicateError(String(error));
    } finally {
      finishVaultTask();
    }
  };
  const runVaultAction = async (action: VaultAction) => {
    if (switching === undefined || vaultBusy.current) {
      return;
    }
    vaultBusy.current = true;
    try {
      const { controls, onChange } = switching;
      if (!(await mayLeaveVault(dirty, () => controls.confirmUnsaved(), saveNow))) {
        return;
      }
      if (action === 'close') {
        await controls.closeVault();
        vaultLeft.current = true;
        onChange(null);
        return;
      }
      const result = await (action === 'open' ? controls.openVault() : controls.createVault());
      if (result.ok) {
        vaultLeft.current = true;
        onChange(result.snapshot);
      }
    } finally {
      finishVaultTask();
    }
  };
  const showRequestedView = (view: LaunchView | null) => {
    setLayout((current) => {
      const next = requestedLayout(current, storedMode.current, view);
      if (next.layout !== current) {
        storedMode.current = next.storedMode;
      }
      return next.layout;
    });
  };
  const openRequested = async (request: OpenRequest) => {
    const openAt = switching?.controls.openVaultAt;
    if (switching === undefined || openAt === undefined) {
      return;
    }
    const { controls, onChange } = switching;
    await handleOpenRequest(request, {
      busy: vaultBusy,
      left: vaultLeft,
      dirty,
      confirm: () => controls.confirmUnsaved(),
      save: saveNow,
      openAt,
      isOpenVault: controls.isOpenVault?.bind(controls),
      showView: showRequestedView,
      onChange,
      finish: finishVaultTask,
    });
  };
  latestOpenRequest.current = openRequested;
  const latestVaultAction = useRef(runVaultAction);
  latestVaultAction.current = runVaultAction;
  const vaultControls = switching?.controls;
  useEffect(
    () =>
      vaultControls?.onMenuAction((action) => {
        void latestVaultAction.current(action);
      }),
    [vaultControls],
  );
  useEffect(
    () =>
      vaultControls?.onOpenRequest?.((request) =>
        openRequests.offer(
          request,
          vaultBusy.current,
          (next) => void latestOpenRequest.current(next),
        ),
      ),
    [vaultControls, openRequests],
  );
  const applyExternal = (change: ExternalChange) => {
    setSnapshot(change.snapshot);
    setFolders(change.folders);
    if (change.message !== null) {
      setTaskNotice(`The graph could not follow a change on disk: ${change.message}`);
    }
    const id = selectedId;
    dispatch({ type: 'removed', ids: change.changes.deleted.filter((deleted) => deleted !== id) });
    if (id !== null && change.changes.deleted.includes(id)) {
      dispatch({ type: 'diskChanged', id, note: null });
    } else if (id !== null && change.changes.modified.includes(id)) {
      void followDisk(conflictContext, id);
    }
  };
  const latestExternal = useRef(applyExternal);
  latestExternal.current = applyExternal;
  useEffect(
    () => vaultControls?.onGraphChanged((change) => latestExternal.current(change)),
    [vaultControls],
  );
  const vaultItems: MenuItem[] = [
    ...creationItems(''),
    ...revealItem(''),
    {
      label: 'Open another vault',
      icon: faFolderOpen,
      onSelect: () => void runVaultAction('open'),
    },
    {
      label: 'Create new vault',
      icon: faFolderPlus,
      onSelect: () => void runVaultAction('create'),
    },
    { label: 'Close vault', icon: faXmark, onSelect: () => void runVaultAction('close') },
  ];
  const [taskNotice, setTaskNotice] = useState<string | null>(null);
  const togglingTask = useRef(false);
  const toggleTask = (body: string) => {
    if (panel.kind !== 'viewing' || source.saveNote === undefined || togglingTask.current) {
      return;
    }
    const { note } = panel;
    togglingTask.current = true;
    setTaskNotice(null);
    source.saveNote(note.id, note.content.slice(0, note.bodyStart) + body, note.baseline).then(
      (result) => {
        togglingTask.current = false;
        if (result.ok) {
          setSnapshot(result.snapshot);
          dispatch({ type: 'refreshed', note: result.note });
        } else {
          setTaskNotice(result.message);
          if (result.conflict !== undefined) {
            void followDisk(conflictContext, note.id);
          }
        }
      },
      (error: unknown) => {
        togglingTask.current = false;
        setTaskNotice(String(error));
      },
    );
  };
  useEffect(() => setTaskNotice(null), [selectedId]);
  const conflictActions =
    panel.kind === 'editing' && panel.conflict !== undefined
      ? {
          onConfirm: (choice: 'overwrite' | 'reload' | null) =>
            dispatch({ type: 'confirm', choice }),
          onReload: () => dispatch({ type: 'reload' }),
          onOverwrite: () => {
            if (panel.conflict?.kind === 'changed' && panel.conflict.confirming === 'overwrite') {
              void overwrite(conflictContext, panel.note.id, panel.text, panel.conflict.disk);
            }
          },
          onRestore: () => {
            if (panel.conflict?.kind === 'missing') {
              void restore(conflictContext, panel.note.id, panel.text);
            }
          },
          onCopy: () => {
            void navigator.clipboard?.writeText(panel.text).catch(() => undefined);
          },
        }
      : undefined;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (
        canCreate &&
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'n'
      ) {
        event.preventDefault();
        if (!event.repeat && !pendingEntry && !vaultBusy.current) startEntry('note', '');
        return;
      }
      const activeId = mode === 'graph' ? graphNodeId : selectedId;
      const shortcut = resolveExplorerShortcut({
        key: event.key,
        metaOrCtrl: event.metaKey || event.ctrlKey,
        shift: event.shiftKey,
        alt: event.altKey,
        defaultPrevented: event.defaultPrevented,
        isComposing: event.isComposing,
        inTextField:
          (event.target instanceof HTMLElement && event.target.isContentEditable) ||
          (event.target instanceof Element &&
            event.target.closest('input, textarea, select, [contenteditable="true"]') !== null),
        hasTextSelection: (window.getSelection()?.toString() ?? '').length > 0,
        blocked:
          pendingEntry !== null ||
          explorerMenu !== null ||
          vaultMenu !== null ||
          duplicateRequest !== null ||
          session.pending !== null ||
          (panel.kind === 'editing' && panel.conflict !== undefined) ||
          (event.target instanceof Element &&
            event.target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null),
        canDuplicate: source.duplicateNote !== undefined,
        activeNoteId: activeId,
        selectedFolder,
        copiedNoteId,
      });
      if (shortcut !== null) {
        event.preventDefault();
        if (!event.repeat) {
          if (shortcut.kind === 'copy') {
            setCopiedNoteId(shortcut.id);
          } else if (shortcut.kind === 'paste') {
            void duplicate(shortcut.id, false, shortcut.folder);
          } else {
            void duplicate(shortcut.id);
          }
        }
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === SAVE_KEY) {
        event.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const widths = fittedWidths(layout, windowWidth);
  const selectedNote = selectedId === null ? null : (notesById.get(selectedId) ?? null);
  const graphNode = graphNodeId === null ? null : (notesById.get(graphNodeId) ?? null);
  const selection: Selection =
    mode === 'notes'
      ? selectedId === null
        ? null
        : { kind: 'node', id: selectedId }
      : selectedEdge !== null
        ? { kind: 'edge', edge: selectedEdge }
        : graphNodeId !== null
          ? { kind: 'node', id: graphNodeId }
          : null;
  const sideShown = sideColumnShown(layout);
  const columnShown = mode === 'graph' || sideShown;
  const canvasShown = mode !== 'notes';
  const detailsShown = layout.infoOpen;
  const details = (
    <aside className="details-panel" aria-label="Details">
      <InfoPanel
        snapshot={snapshot}
        selection={selection}
        notesById={notesById}
        onSelect={openFromList}
        overview={mode !== 'notes'}
        onTag={toggleTagFromNote}
        tagRelatedOf={(id) => ({
          count: tagRelatedCounts.get(id) ?? 0,
          atLeast: snapshot.tagRelations.truncated,
        })}
        onOpenNote={openInWorkspace}
        openNoteId={mode === 'graph' ? null : selectedId}
        tagMatch={
          activeEntry === undefined
            ? null
            : { tag: activeEntry.tag, count: activeEntry.noteIds.length }
        }
      />
    </aside>
  );

  return (
    <div className="app">
      <Toolbar
        graphMode={mode}
        onGraphMode={(graphMode) => setLayout((current) => ({ ...current, graphMode }))}
        infoOpen={layout.infoOpen}
        onToggleInfo={() => setLayout((current) => ({ ...current, infoOpen: !current.infoOpen }))}
        onBrandMenu={switching === undefined ? undefined : setVaultMenu}
        brandMenuOpen={vaultMenu !== null}
      />
      {duplicateRequest !== null && (
        <div className="note-confirm vault-notice" role="alert">
          <p>
            Save changes to {selectedId} before duplicating {duplicateRequest.id}?
          </p>
          <button
            type="button"
            className="button primary"
            onClick={() => void duplicate(duplicateRequest.id, true, duplicateRequest.folder)}
          >
            Save and duplicate
          </button>
          <button type="button" className="button" onClick={() => setDuplicateRequest(null)}>
            Cancel
          </button>
        </div>
      )}
      {duplicateError && (
        <div className="note-confirm vault-notice" role="alert">
          <p>{duplicateError}</p>
          <button type="button" className="button" onClick={() => setDuplicateError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {!leftoversHidden && (
        <LeftoverNotice
          leftovers={leftovers}
          message={leftoverMessage}
          busy={recovering}
          onRestore={recover}
          onReveal={reveal === undefined ? undefined : (path) => void reveal(path)}
          onDismiss={() => setLeftoversHidden(true)}
        />
      )}
      {explorerMenu !== null && (
        <ContextMenu
          items={explorerItems(explorerMenu.target)}
          anchor={explorerMenu.anchor}
          label="File"
          onClose={closeExplorerMenu}
        />
      )}
      {vaultMenu !== null && (
        <ContextMenu items={vaultItems} anchor={vaultMenu} label="Vault" onClose={closeVaultMenu} />
      )}
      <main
        className="layout"
        style={{
          gridTemplateColumns: [
            `${widths.explorer}px`,
            layout.explorerOpen ? 'var(--splitter)' : '0',
            'minmax(0, 1fr)',
            sideShown ? 'var(--splitter)' : '0',
            `${widths.side}px`,
          ].join(' '),
        }}
      >
        {!layout.explorerOpen && (
          <SidebarRail
            onExpand={() => setLayout((current) => ({ ...current, explorerOpen: true }))}
          />
        )}
        {layout.explorerOpen && (
          <>
            <Sidebar
              vaultName={snapshot.vaultName}
              onVaultMenu={switching === undefined ? undefined : setVaultMenu}
              tab={layout.sidebarTab}
              onCollapse={() => setLayout((current) => ({ ...current, explorerOpen: false }))}
              onTab={(sidebarTab) => setLayout((current) => ({ ...current, sidebarTab }))}
              files={
                <FileExplorer
                  notes={snapshot.notes}
                  folders={folders}
                  activeId={mode === 'graph' ? graphNodeId : selectedId}
                  dirty={dirty}
                  onOpen={openFromList}
                  selectedFolder={selectedFolder}
                  onSelectFolder={setSelectedFolder}
                  onClearSelection={() => {
                    setSelectedFolder(null);
                    if (mode === 'graph' || selectedId === null) {
                      clearGraphSelection();
                    } else {
                      navigate({ kind: 'open', id: null });
                    }
                  }}
                  pending={pendingEntry}
                  onCreate={createEntry}
                  onCancelCreate={() => setPendingEntry(null)}
                  onContextMenu={(target, anchor) =>
                    setExplorerMenu(explorerItems(target).length > 0 ? { target, anchor } : null)
                  }
                />
              }
              tags={
                <TagBrowser
                  entries={tags}
                  notesById={notesById}
                  activeTag={activeEntry?.tag ?? null}
                  activeNoteId={mode === 'graph' ? graphNodeId : selectedId}
                  sort={layout.tagSort}
                  onSort={(tagSort) => setLayout((current) => ({ ...current, tagSort }))}
                  onTag={setActiveTag}
                  onOpen={openFromList}
                />
              }
            />
            <Splitter
              label="Resize the file explorer"
              area="s1"
              width={widths.explorer}
              direction={1}
              onResize={(width) => setLayout((current) => withExplorerWidth(current, width))}
            />
          </>
        )}
        {mode !== 'graph' &&
          (isEmpty ? (
            <section className="workspace" aria-label="Note">
              <p className="empty-state">This vault has no Markdown notes.</p>
            </section>
          ) : (
            <NoteContent
              panel={panel}
              title={selectedNote?.title ?? null}
              emptyMessage={
                mode === 'notes'
                  ? 'Open a note from the file explorer.'
                  : 'Open a note from the file explorer or the graph.'
              }
              tags={selectedNote?.tags}
              activeTag={activeEntry?.tag ?? null}
              onTag={toggleTagFromNote}
              links={selectedNote?.links}
              onOpenLink={open}
              pending={session.pending}
              canEdit={source.saveNote !== undefined}
              onBack={canGoBack ? goBack : undefined}
              onEdit={() => dispatch({ type: 'edit' })}
              onView={() => navigate({ kind: 'view' })}
              onChange={(text) => dispatch({ type: 'change', text })}
              onSave={save}
              onDiscard={() => dispatch({ type: 'discard' })}
              onKeepEditing={() => dispatch({ type: 'keepEditing' })}
              onToggleTask={source.saveNote === undefined ? undefined : toggleTask}
              notice={taskNotice}
              conflictActions={conflictActions}
            />
          ))}
        {sideShown && (
          <Splitter
            label="Resize the right column"
            area="s3"
            width={widths.side}
            direction={-1}
            onResize={(width) => setLayout((current) => withGraphWidth(current, width))}
          />
        )}
        {columnShown && (
          <section
            className={mode === 'graph' ? 'graph-column' : 'graph-column side'}
            style={{
              gridArea: mode === 'graph' ? 'center' : 'side',
              gridTemplateRows:
                canvasShown && detailsShown
                  ? `minmax(160px, 1fr) var(--splitter) minmax(96px, ${layout.detailsHeight}px)`
                  : 'minmax(0, 1fr)',
            }}
            aria-label={canvasShown ? 'Graph' : 'Details'}
          >
            {canvasShown &&
              (isEmpty ? (
                <p className="empty-state">No notes to show.</p>
              ) : (
                <div className="graph-view">
                  {view === '3d' ? (
                    <Graph3DView
                      notes={snapshot.notes}
                      edges={snapshot.edges}
                      selectedId={graphNodeId}
                      selectedEdge={selectedEdge}
                      matching={matching}
                      tagRelations={drawnTagRelations}
                      onSelect={tapNode}
                      onOpen={openInWorkspace}
                      onClear={clearGraphSelection}
                      onSelectEdge={setSelectedEdge}
                      fitRequest={fitRequest}
                      memory={memory3d}
                      pinned={pinned3d}
                      onPin={pin3d}
                      onLayoutChange={persist3d}
                      resetRequest={resetRequest}
                      onFail={failStart3d}
                      onContextLost={lose3d}
                    />
                  ) : (
                    <GraphCanvas
                      notes={snapshot.notes}
                      edges={snapshot.edges}
                      selectedId={graphNodeId}
                      selectedEdge={selectedEdge}
                      matching={matching}
                      tagRelations={drawnTagRelations}
                      onSelect={tapNode}
                      onOpen={openInWorkspace}
                      onClear={clearGraphSelection}
                      onSelectEdge={setSelectedEdge}
                      fitRequest={fitRequest}
                      memory={memory}
                      onLayoutChange={persist2d}
                      resetRequest={resetRequest}
                    />
                  )}
                  {selectedEdge === null && graphNode !== null && <GraphLegend note={graphNode} />}
                  {notice3d && failure3d !== null && (
                    <p className="graph-notice" role="status">
                      <span>{unavailable3d}</span>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Dismiss"
                        title="Dismiss"
                        onClick={() => setNotice3d(false)}
                      >
                        <Icon icon={faXmark} />
                      </button>
                    </p>
                  )}
                  <div className="graph-controls">
                    <div className="graph-control-group">
                      <GraphViewToggle view={view} unavailable={unavailable3d} onView={setView} />
                    </div>
                    <div className="graph-control-group" role="group" aria-label="Graph navigation">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Fit the graph to the view"
                        title="Fit the graph to the view"
                        onClick={() => setFitRequest((count) => count + 1)}
                      >
                        <Icon icon={faCrosshairs} />
                      </button>
                      <LayoutControls
                        view={view}
                        pinnedTitle={
                          graphNodeId !== null && pinned3d.has(graphNodeId)
                            ? (graphNode?.title ?? graphNodeId)
                            : null
                        }
                        onUnpin={() =>
                          setPinned3d((current) => {
                            const next = new Set(current);
                            if (graphNodeId !== null) {
                              next.delete(graphNodeId);
                            }
                            return next;
                          })
                        }
                        onReset={() => {
                          if (view === '3d') {
                            setPinned3d(new Set());
                          }
                          setResetRequest((count) => count + 1);
                        }}
                      />
                    </div>
                    <div className="graph-control-group" role="group" aria-label="Tag relations">
                      <TagLayerControls
                        enabled={tagLayer}
                        onToggle={() => setTagLayer((current) => !current)}
                        threshold={tagThreshold}
                        max={maxSharedTags}
                        onThreshold={setTagThreshold}
                        data={snapshot.tagRelations}
                        shown={drawnTagRelations.length}
                      />
                    </div>
                    {activeEntry !== undefined && (
                      <div className="graph-control-group" role="group" aria-label="Tag filter">
                        <ActiveTagChip tag={activeEntry.tag} onClear={() => setActiveTag(null)} />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            {canvasShown && detailsShown && (
              <Splitter
                label="Resize the details panel"
                horizontal
                width={layout.detailsHeight}
                direction={-1}
                onResize={(height) => setLayout((current) => withDetailsHeight(current, height))}
              />
            )}
            {detailsShown && details}
          </section>
        )}
      </main>
    </div>
  );
}
