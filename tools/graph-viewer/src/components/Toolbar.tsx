interface ToolbarProps {
  vaultName: string;
  noteCount: number;
  edgeCount: number;
  canFit: boolean;
  onFit: () => void;
}

export function Toolbar({ vaultName, noteCount, edgeCount, canFit, onFit }: ToolbarProps) {
  return (
    <header className="toolbar">
      <span className="brand">Synora</span>
      <span className="vault" title={vaultName}>
        {vaultName}
      </span>
      <span className="counts">
        {noteCount} {noteCount === 1 ? 'note' : 'notes'} · {edgeCount}{' '}
        {edgeCount === 1 ? 'edge' : 'edges'}
      </span>
      <button type="button" className="button" onClick={onFit} disabled={!canFit}>
        Fit to screen
      </button>
    </header>
  );
}
