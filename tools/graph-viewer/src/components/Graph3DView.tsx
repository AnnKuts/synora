import { Component, lazy, type ReactNode, Suspense } from 'react';
import type { GraphCanvas3DProps } from './GraphCanvas3D.js';

const GraphCanvas3D = lazy(async () => ({
  default: (await import('./GraphCanvas3D.js')).GraphCanvas3D,
}));

class Graph3DBoundary extends Component<
  { onFail: (error: unknown) => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    this.props.onFail(error);
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

export function Graph3DView({
  onFail,
  ...props
}: GraphCanvas3DProps & { onFail: (error: unknown) => void }) {
  return (
    <Graph3DBoundary onFail={onFail}>
      <Suspense
        fallback={
          <p className="graph-loading" role="status">
            Loading the 3D view…
          </p>
        }
      >
        <GraphCanvas3D {...props} />
      </Suspense>
    </Graph3DBoundary>
  );
}
