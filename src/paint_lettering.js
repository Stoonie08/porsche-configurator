// Wide display lettering for the paint selector. All glyphs share a baseline.
const glyphs = {
  A: 'M0 20 14 0H25L39 20H30L27 16H12L9 20ZM16 11H23L19.5 5Z',
  B: 'M0 0H29Q36 0 36 5Q36 8 32 9Q38 10 38 15Q38 20 30 20H0ZM8 5V8H26Q28 8 28 6.5T26 5ZM8 12V15H28Q30 15 30 13.5T28 12Z',
  C: 'M36 0H9Q0 0 0 7V13Q0 20 9 20H36V14H11Q8 14 8 12V8Q8 6 11 6H36Z',
  D: 'M0 0H28Q38 0 38 8V12Q38 20 28 20H0ZM8 6V14H26Q30 14 30 11V9Q30 6 26 6Z',
  E: 'M0 0H36V5H8V8H32V12H8V15H36V20H0Z',
  F: 'M0 0H36V6H8V9H31V14H8V20H0Z',
  G: 'M37 0H9Q0 0 0 7V13Q0 20 9 20H37V8H19V13H29V14H11Q8 14 8 12V8Q8 6 11 6H37Z',
  H: 'M0 0H8V7H29V0H37V20H29V13H8V20H0Z',
  I: 'M0 0H8V20H0Z',
  J: 'M27 0H35V13Q35 20 27 20H8Q0 20 0 13V11H8V12Q8 14 11 14H24Q27 14 27 12Z',
  K: 'M0 0H8V7H14L26 0H38L22 10L38 20H25L14 13H8V20H0Z',
  L: 'M0 0H8V14H35V20H0Z',
  N: 'M0 0H10L30 13V0H38V20H28L8 7V20H0Z',
  O: 'M9 0H29Q38 0 38 7V13Q38 20 29 20H9Q0 20 0 13V7Q0 0 9 0ZM11 6Q8 6 8 8V12Q8 14 11 14H27Q30 14 30 12V8Q30 6 27 6Z',
  R: 'M0 0H29Q37 0 37 6V8Q37 12 32 13L39 20H28L21 13H8V20H0ZM8 5V8H26Q29 8 29 6.5T26 5Z',
  S: 'M36 0H8Q0 0 0 6T8 12H27Q30 12 30 13.5T27 15H0V20H30Q38 20 38 14T30 8H11Q8 8 8 6.5T11 5H36Z',
  T: 'M0 0H38V6H23V20H15V6H0Z',
  U: 'M0 0H8V12Q8 14 11 14H27Q30 14 30 12V0H38V13Q38 20 29 20H9Q0 20 0 13Z',
  W: 'M0 0H9L15 12L22 0H30L37 12L43 0H52L42 20H33L26 8L19 20H10Z',
};
const widths = { A:39,B:38,C:36,D:38,E:36,F:36,G:37,H:37,I:8,J:35,K:38,L:35,N:38,O:38,R:39,S:38,T:38,U:38,W:52 };
// Use the same canvas for every label so narrow swatches scale them equally.
const labelWidth = 461; // Original White is the longest label.

export function paintLettering(name) {
  let x = 0;
  let paths = '';
  for (const letter of name.toUpperCase()) {
    if (letter === ' ') { x += 12; continue; }
    if (!glyphs[letter]) continue;
    paths += `<path transform="translate(${x} 0)" d="${glyphs[letter]}"/>`;
    x += widths[letter] + 3;
  }
  const offset = (labelWidth - (x - 3)) / 2;
  return `<svg class="paint-lettering" aria-hidden="true" viewBox="0 0 ${labelWidth} 20" preserveAspectRatio="xMidYMax meet" fill="currentColor" fill-rule="evenodd"><g transform="translate(${offset} 0)">${paths}</g></svg>`;
}
