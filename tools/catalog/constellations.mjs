/**
 * The 88 IAU constellations: abbreviation → name, and the hand-set appeal weight.
 *
 * The abbreviations are HYG's and OpenNGC's join key, so this table is what turns
 * 'UMa' into something a narrator can say. Names carry their diacritics (Boötes) —
 * the TTS side takes UTF-8 and the console displays it, and stripping them would be
 * a lie about the name rather than a simplification.
 *
 * `appeal` is the 0..1 weight SkyObject already uses to break scheduling ties. It is
 * hand-set here rather than derived from brightness because prominence and fame are
 * not the same thing: Crux is small and faint by integrated light and nobody would
 * thank you for demoting it, while Hydra is the largest constellation in the sky and
 * almost nobody can point at it. The builder emits a *computed* prominence alongside
 * this, so the two can be compared before either is trusted.
 */
export const CONSTELLATIONS = {
  And: { name: 'Andromeda', appeal: 0.7 },
  Ant: { name: 'Antlia', appeal: 0.15 },
  Aps: { name: 'Apus', appeal: 0.15 },
  Aqr: { name: 'Aquarius', appeal: 0.55 },
  Aql: { name: 'Aquila', appeal: 0.65 },
  Ara: { name: 'Ara', appeal: 0.25 },
  Ari: { name: 'Aries', appeal: 0.5 },
  Aur: { name: 'Auriga', appeal: 0.6 },
  Boo: { name: 'Boötes', appeal: 0.65 },
  Cae: { name: 'Caelum', appeal: 0.1 },
  Cam: { name: 'Camelopardalis', appeal: 0.2 },
  Cnc: { name: 'Cancer', appeal: 0.5 },
  CVn: { name: 'Canes Venatici', appeal: 0.35 },
  CMa: { name: 'Canis Major', appeal: 0.8 },
  CMi: { name: 'Canis Minor', appeal: 0.45 },
  Cap: { name: 'Capricornus', appeal: 0.45 },
  Car: { name: 'Carina', appeal: 0.55 },
  Cas: { name: 'Cassiopeia', appeal: 0.85 },
  Cen: { name: 'Centaurus', appeal: 0.6 },
  Cep: { name: 'Cepheus', appeal: 0.45 },
  Cet: { name: 'Cetus', appeal: 0.4 },
  Cha: { name: 'Chamaeleon', appeal: 0.1 },
  Cir: { name: 'Circinus', appeal: 0.1 },
  Col: { name: 'Columba', appeal: 0.2 },
  Com: { name: 'Coma Berenices', appeal: 0.4 },
  CrA: { name: 'Corona Australis', appeal: 0.25 },
  CrB: { name: 'Corona Borealis', appeal: 0.55 },
  Crv: { name: 'Corvus', appeal: 0.45 },
  Crt: { name: 'Crater', appeal: 0.25 },
  Cru: { name: 'Crux', appeal: 0.85 },
  Cyg: { name: 'Cygnus', appeal: 0.85 },
  Del: { name: 'Delphinus', appeal: 0.5 },
  Dor: { name: 'Dorado', appeal: 0.25 },
  Dra: { name: 'Draco', appeal: 0.55 },
  Equ: { name: 'Equuleus', appeal: 0.1 },
  Eri: { name: 'Eridanus', appeal: 0.4 },
  For: { name: 'Fornax', appeal: 0.15 },
  Gem: { name: 'Gemini', appeal: 0.75 },
  Gru: { name: 'Grus', appeal: 0.3 },
  Her: { name: 'Hercules', appeal: 0.6 },
  Hor: { name: 'Horologium', appeal: 0.1 },
  Hya: { name: 'Hydra', appeal: 0.35 },
  Hyi: { name: 'Hydrus', appeal: 0.1 },
  Ind: { name: 'Indus', appeal: 0.1 },
  Lac: { name: 'Lacerta', appeal: 0.15 },
  Leo: { name: 'Leo', appeal: 0.75 },
  LMi: { name: 'Leo Minor', appeal: 0.15 },
  Lep: { name: 'Lepus', appeal: 0.35 },
  Lib: { name: 'Libra', appeal: 0.4 },
  Lup: { name: 'Lupus', appeal: 0.25 },
  Lyn: { name: 'Lynx', appeal: 0.15 },
  Lyr: { name: 'Lyra', appeal: 0.8 },
  Men: { name: 'Mensa', appeal: 0.1 },
  Mic: { name: 'Microscopium', appeal: 0.1 },
  Mon: { name: 'Monoceros', appeal: 0.3 },
  Mus: { name: 'Musca', appeal: 0.2 },
  Nor: { name: 'Norma', appeal: 0.1 },
  Oct: { name: 'Octans', appeal: 0.15 },
  Oph: { name: 'Ophiuchus', appeal: 0.5 },
  Ori: { name: 'Orion', appeal: 0.98 },
  Pav: { name: 'Pavo', appeal: 0.25 },
  Peg: { name: 'Pegasus', appeal: 0.7 },
  Per: { name: 'Perseus', appeal: 0.65 },
  Phe: { name: 'Phoenix', appeal: 0.2 },
  Pic: { name: 'Pictor', appeal: 0.1 },
  Psc: { name: 'Pisces', appeal: 0.45 },
  PsA: { name: 'Piscis Austrinus', appeal: 0.35 },
  Pup: { name: 'Puppis', appeal: 0.3 },
  Pyx: { name: 'Pyxis', appeal: 0.1 },
  Ret: { name: 'Reticulum', appeal: 0.1 },
  Sge: { name: 'Sagitta', appeal: 0.25 },
  Sgr: { name: 'Sagittarius', appeal: 0.8 },
  Sco: { name: 'Scorpius', appeal: 0.9 },
  Scl: { name: 'Sculptor', appeal: 0.15 },
  Sct: { name: 'Scutum', appeal: 0.25 },
  Ser: { name: 'Serpens', appeal: 0.3 },
  Sex: { name: 'Sextans', appeal: 0.1 },
  Tau: { name: 'Taurus', appeal: 0.8 },
  Tel: { name: 'Telescopium', appeal: 0.1 },
  Tri: { name: 'Triangulum', appeal: 0.3 },
  TrA: { name: 'Triangulum Australe', appeal: 0.25 },
  Tuc: { name: 'Tucana', appeal: 0.2 },
  UMa: { name: 'Ursa Major', appeal: 0.9 },
  UMi: { name: 'Ursa Minor', appeal: 0.75 },
  Vel: { name: 'Vela', appeal: 0.35 },
  Vir: { name: 'Virgo', appeal: 0.55 },
  Vol: { name: 'Volans', appeal: 0.1 },
  Vul: { name: 'Vulpecula', appeal: 0.15 },
};

/**
 * OpenNGC's object-type codes, mapped to something a script can be written about.
 *
 * The distinction that earns its place is extended-versus-point: it is what decides
 * `washesOutUnderMoon`, and a globular cluster under a full Moon really does behave
 * differently from a planetary nebula. Types not listed are deliberately dropped by
 * the builder rather than guessed at — see build_catalog.mjs.
 */
export const NGC_TYPES = {
  G: { label: 'galaxy', extended: true },
  GPair: { label: 'galaxy pair', extended: true },
  GTrpl: { label: 'galaxy triplet', extended: true },
  GGroup: { label: 'group of galaxies', extended: true },
  PN: { label: 'planetary nebula', extended: true },
  OCl: { label: 'open cluster', extended: false },
  GCl: { label: 'globular cluster', extended: false },
  'Cl+N': { label: 'cluster with nebulosity', extended: true },
  EmN: { label: 'emission nebula', extended: true },
  RfN: { label: 'reflection nebula', extended: true },
  Neb: { label: 'nebula', extended: true },
  SNR: { label: 'supernova remnant', extended: true },
  HII: { label: 'H II region', extended: true },
  DrkN: { label: 'dark nebula', extended: true },
  '*Ass': { label: 'stellar association', extended: false },
  '**': { label: 'double star', extended: false },
  '*': { label: 'star', extended: false },
  Dup: { label: 'duplicate entry', extended: true },
};
