export type PreTrackOccurrence = [
  raw: string,
  start: number,
  end: number,
  target: string,
  heading: string | null,
  label: string | null,
];

export const PRE_TRACK_COMMENT_DOCUMENTS: Readonly<Record<number, readonly PreTrackOccurrence[]>> =
  {
    9: [
      ['[[A|b]]', 31, 38, 'A', null, 'b'],
      ['[[A#h]]', 52, 59, 'A', 'h', null],
    ],
    30: [
      ['[[a*b_c~d=e%f]]', 4, 19, 'a*b_c~d=e%f', null, null],
      ['[[A|b]]', 32, 39, 'A', null, 'b'],
      ['[[A]]', 54, 59, 'A', null, null],
    ],
    31: [
      ['[[A#h]]', 15, 22, 'A', 'h', null],
      ['[[A]]', 30, 35, 'A', null, null],
    ],
    81: [
      ['[[A#h]]', 21, 28, 'A', 'h', null],
      ['[[A#h]]', 48, 55, 'A', 'h', null],
    ],
    92: [['[[A|b]]', 100, 107, 'A', null, 'b']],
    135: [
      ['[[A\\|B]]', 4, 12, 'A|B', null, null],
      ['[[A]]', 34, 39, 'A', null, null],
      ['[[A]]', 73, 78, 'A', null, null],
    ],
    167: [
      ['[[a*b_c~d=e%f]]', 17, 32, 'a*b_c~d=e%f', null, null],
      ['[[A\\|B]]', 51, 59, 'A|B', null, null],
      ['[[A|b]]', 66, 73, 'A', null, 'b'],
    ],
    217: [['[[A]]', 7, 12, 'A', null, null]],
    259: [['[[A|b]]', 56, 63, 'A', null, 'b']],
    261: [
      ['[[A#h]]', 15, 22, 'A', 'h', null],
      ['[[Graph Theory]]', 40, 56, 'Graph Theory', null, null],
      ['[[Graph Theory]]', 57, 73, 'Graph Theory', null, null],
      ['[[A#h|l]]', 81, 90, 'A', 'h', 'l'],
    ],
    293: [
      ['[[A|b]]', 25, 32, 'A', null, 'b'],
      ['[[A\\|B]]', 39, 47, 'A|B', null, null],
      ['[[A]]', 51, 56, 'A', null, null],
    ],
    314: [
      ['[[A#h]]', 76, 83, 'A', 'h', null],
      ['[[A\\|B]]', 89, 97, 'A|B', null, null],
      ['[[Graph Theory]]', 103, 119, 'Graph Theory', null, null],
      ['[[Graph Theory]]', 140, 156, 'Graph Theory', null, null],
    ],
    359: [
      ['[[A|b]]', 37, 44, 'A', null, 'b'],
      ['[[a*b_c~d=e%f]]', 79, 94, 'a*b_c~d=e%f', null, null],
    ],
    459: [['[[A]]', 59, 64, 'A', null, null]],
    462: [
      ['[[A#h]]', 49, 56, 'A', 'h', null],
      ['[[A\\|B]]', 68, 76, 'A|B', null, null],
    ],
    511: [],
    512: [
      ['[[A#h|l]]', 22, 31, 'A', 'h', 'l'],
      ['[[A]]', 51, 56, 'A', null, null],
      ['[[A#h]]', 118, 125, 'A', 'h', null],
    ],
    551: [],
    585: [
      ['[[A#h]]', 29, 36, 'A', 'h', null],
      ['[[A|b]]', 44, 51, 'A', null, 'b'],
    ],
    659: [['[[A]]', 64, 69, 'A', null, null]],
    689: [
      ['[[A\\|B]]', 51, 59, 'A|B', null, null],
      ['[[A#h|l]]', 66, 75, 'A', 'h', 'l'],
      ['[[a*b_c~d=e%f]]', 87, 102, 'a*b_c~d=e%f', null, null],
      ['[[Graph Theory]]', 107, 123, 'Graph Theory', null, null],
    ],
    709: [['[[A|b]]', 32, 39, 'A', null, 'b']],
    833: [
      ['[[A\\|B]]', 21, 29, 'A|B', null, null],
      ['[[A\\|B]]', 71, 79, 'A|B', null, null],
    ],
    885: [
      ['[[A|b]]', 12, 19, 'A', null, 'b'],
      ['[[A|b]]', 25, 32, 'A', null, 'b'],
      ['[[Graph Theory]]', 74, 90, 'Graph Theory', null, null],
    ],
    902: [
      ['[[A\\|B]]', 44, 52, 'A|B', null, null],
      ['[[A]]', 95, 100, 'A', null, null],
      ['[[A]]', 108, 113, 'A', null, null],
    ],
    911: [
      ['[[A#h|l]]', 21, 30, 'A', 'h', 'l'],
      ['[[A\\|B]]', 31, 39, 'A|B', null, null],
      ['[[a*b_c~d=e%f]]', 49, 64, 'a*b_c~d=e%f', null, null],
    ],
    928: [
      ['[[a*b_c~d=e%f]]', 15, 30, 'a*b_c~d=e%f', null, null],
      ['[[A#h]]', 35, 42, 'A', 'h', null],
      ['[[A|b]]', 59, 66, 'A', null, 'b'],
      ['[[a*b_c~d=e%f]]', 104, 119, 'a*b_c~d=e%f', null, null],
    ],
    979: [['[[A#h]]', 30, 37, 'A', 'h', null]],
    999: [
      ['[[A]]', 29, 34, 'A', null, null],
      ['[[A|b]]', 43, 50, 'A', null, 'b'],
      ['[[A\\|B]]', 68, 76, 'A|B', null, null],
    ],
    1005: [
      ['[[A]]', 12, 17, 'A', null, null],
      ['[[Graph Theory]]', 24, 40, 'Graph Theory', null, null],
      ['[[Graph Theory]]', 59, 75, 'Graph Theory', null, null],
      ['[[Graph Theory]]', 90, 106, 'Graph Theory', null, null],
      ['[[A|b]]', 125, 132, 'A', null, 'b'],
    ],
    1007: [
      ['[[A#h|l]]', 32, 41, 'A', 'h', 'l'],
      ['[[a*b_c~d=e%f]]', 50, 65, 'a*b_c~d=e%f', null, null],
    ],
    1113: [['[[A]]', 34, 39, 'A', null, null]],
    1114: [['[[A\\|B]]', 55, 63, 'A|B', null, null]],
    1182: [
      ['[[A|b]]', 50, 57, 'A', null, 'b'],
      ['[[A|b]]', 57, 64, 'A', null, 'b'],
      ['[[a*b_c~d=e%f]]', 80, 95, 'a*b_c~d=e%f', null, null],
    ],
    1275: [
      ['[[a*b_c~d=e%f]]', 18, 33, 'a*b_c~d=e%f', null, null],
      ['[[a*b_c~d=e%f]]', 54, 69, 'a*b_c~d=e%f', null, null],
      ['[[A]]', 69, 74, 'A', null, null],
      ['[[A|b]]', 82, 89, 'A', null, 'b'],
      ['[[a*b_c~d=e%f]]', 98, 113, 'a*b_c~d=e%f', null, null],
    ],
    1288: [
      ['[[a*b_c~d=e%f]]', 20, 35, 'a*b_c~d=e%f', null, null],
      ['[[A]]', 66, 71, 'A', null, null],
      ['[[A]]', 78, 83, 'A', null, null],
      ['[[Graph Theory]]', 89, 105, 'Graph Theory', null, null],
      ['[[a*b_c~d=e%f]]', 105, 120, 'a*b_c~d=e%f', null, null],
    ],
    1322: [
      ['[[A#h]]', 30, 37, 'A', 'h', null],
      ['[[A]]', 40, 45, 'A', null, null],
      ['[[A#h]]', 90, 97, 'A', 'h', null],
      ['[[a*b_c~d=e%f]]', 97, 112, 'a*b_c~d=e%f', null, null],
    ],
    1346: [
      ['[[A#h]]', 7, 14, 'A', 'h', null],
      ['[[A\\|B]]', 14, 22, 'A|B', null, null],
      ['[[A|b]]', 24, 31, 'A', null, 'b'],
    ],
    1380: [
      ['[[a*b_c~d=e%f]]', 25, 40, 'a*b_c~d=e%f', null, null],
      ['[[A#h|l]]', 43, 52, 'A', 'h', 'l'],
      ['[[A#h|l]]', 52, 61, 'A', 'h', 'l'],
      ['[[A#h|l]]', 76, 85, 'A', 'h', 'l'],
      ['[[A|b]]', 116, 123, 'A', null, 'b'],
    ],
    1399: [
      ['[[Graph Theory]]', 0, 16, 'Graph Theory', null, null],
      ['[[A|b]]', 16, 23, 'A', null, 'b'],
      ['[[a*b_c~d=e%f]]', 35, 50, 'a*b_c~d=e%f', null, null],
      ['[[A#h]]', 73, 80, 'A', 'h', null],
    ],
    1407: [],
    1462: [
      ['[[A]]', 2, 7, 'A', null, null],
      ['[[A#h|l]]', 15, 24, 'A', 'h', 'l'],
      ['[[A]]', 133, 138, 'A', null, null],
    ],
    1499: [['[[Graph Theory]]', 12, 28, 'Graph Theory', null, null]],
  };
