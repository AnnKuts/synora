import { describe, expectTypeOf, it } from 'vitest';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import type { LinkResolution, LookupTier } from '../../src/resolver/link-resolver.js';
import type {
  AmbiguousLinkInfo,
  ResolvedLinkInfo,
  UnresolvedLinkInfo,
} from '../../src/types/index.js';

type Candidate<L, T> = { occurrence: WikiLinkOccurrence; link: L; tier: T };

describe('LinkResolution: the lookup tier goes with the status (US-04, syntax 3.4)', () => {
  it('pairs a found link with a tier and an unresolved link with none', () => {
    expectTypeOf<Candidate<ResolvedLinkInfo, 'title'>>().toExtend<LinkResolution>();
    expectTypeOf<Candidate<AmbiguousLinkInfo, LookupTier>>().toExtend<LinkResolution>();
    expectTypeOf<Candidate<UnresolvedLinkInfo, null>>().toExtend<LinkResolution>();
  });

  it('rejects an unresolved link with a tier and a found link without one', () => {
    expectTypeOf<Candidate<UnresolvedLinkInfo, 'path'>>().not.toExtend<LinkResolution>();
    expectTypeOf<Candidate<ResolvedLinkInfo, null>>().not.toExtend<LinkResolution>();
    expectTypeOf<Candidate<AmbiguousLinkInfo, null>>().not.toExtend<LinkResolution>();
  });

  it('narrows the link by the tier', () => {
    const narrow = (resolution: LinkResolution) =>
      resolution.tier === null ? resolution.link : resolution.link;
    expectTypeOf(narrow).returns.toEqualTypeOf<
      UnresolvedLinkInfo | ResolvedLinkInfo | AmbiguousLinkInfo
    >();
    expectTypeOf<
      Extract<LinkResolution, { tier: null }>['link']
    >().toEqualTypeOf<UnresolvedLinkInfo>();
    expectTypeOf<Exclude<LinkResolution, { tier: null }>['link']>().toEqualTypeOf<
      ResolvedLinkInfo | AmbiguousLinkInfo
    >();
  });
});
