import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FileExplorer } from '../src/components/FileExplorer.js';
import { Sidebar } from '../src/components/Sidebar.js';
import type { SnapshotNote } from '../src/snapshot.js';

const explorer = (notes: SnapshotNote[], folders: string[] = []) =>
  renderToStaticMarkup(
    <FileExplorer
      notes={notes}
      folders={folders}
      activeId={null}
      dirty={false}
      onOpen={() => undefined}
      onNewNote={() => undefined}
      onNewFolder={() => undefined}
    />,
  );

describe('creating the first note or folder', () => {
  it('offers New note and New folder only while the Files sidebar is empty', () => {
    const empty = explorer([]);

    expect(empty).toContain('No Markdown notes.');
    expect(empty).toContain('<span>New note</span>');
    expect(empty).toContain('<span>New folder</span>');
    expect(explorer([], ['Drafts'])).not.toContain('New note');
    expect(explorer([{ id: 'A.md' } as SnapshotNote])).not.toContain('New note');
  });

  it('keeps the sidebar header to the vault name and the collapse control', () => {
    const html = renderToStaticMarkup(
      <Sidebar
        vaultName="v"
        tab="files"
        onTab={() => undefined}
        files={null}
        tags={null}
        onCollapse={() => undefined}
      />,
    );
    const header = html.slice(html.indexOf('sidebar-header'), html.indexOf('sidebar-tabs'));

    expect(header.match(/<button/g)).toHaveLength(1);
    expect(header).toContain('aria-label="Collapse the sidebar"');
  });
});
