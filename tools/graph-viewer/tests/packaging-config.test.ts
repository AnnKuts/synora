import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { LAUNCH_PROTOCOL } from '../electron/protocol.js';

const config = parse(await readFile('electron-builder.yml', 'utf8')) as Record<string, unknown>;
const mac = config['mac'] as Record<string, unknown>;

describe('macOS packaging settings (AUD-09, AUD-10)', () => {
  it('signs the whole bundle ad hoc, without hardened runtime and without notarization', () => {
    expect({
      identity: mac['identity'],
      hardenedRuntime: mac['hardenedRuntime'],
      notarize: mac['notarize'],
    }).toEqual({ identity: '-', hardenedRuntime: false, notarize: false });
  });

  it('configures no update feed, so no app-update.yml is packaged', () => {
    expect(config['publish']).toBeNull();
  });

  it('advertises the launch protocol in Info.plist as an integer (AC-25.6)', () => {
    expect(mac['extendInfo']).toEqual({ SynoraLaunchProtocol: LAUNCH_PROTOCOL });
  });
});
