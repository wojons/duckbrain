#!/usr/bin/env node
/**
 * DBR-004 reference-facts recall corpus generator.
 *
 * Emits cases.json: a >= 300-memory PUBLIC-DOMAIN reference corpus plus a
 * fixed case set, for scripts/recall-benchmark/run.mjs. The committed
 * cases.json IS the generator's byte-exact output (deterministic: fixed
 * table order, no randomness, stable JSON.stringify key order); the
 * integration test asserts that identity, so a fresh checkout reproduces
 * the benchmark without running this script.
 *
 * Corpus: short factual documents compiled from public-domain data tables
 * (facts are not copyrightable): the 50 US states (name, postal code,
 * capital, admission year, nickname), the 118 IUPAC chemical elements
 * (name, symbol, atomic number), the US presidency sequence 1-47 (two
 * non-consecutive second terms included), the 38-play Shakespeare canon
 * (First Folio genre classification plus Pericles and The Two Noble
 * Kinsmen), the NATO phonetic alphabet, the Greek alphabet, and the solar
 * system (8 planets + the 5 IAU-recognized dwarf planets).
 *
 * Case design: every expectKeys case queries tokens that are unique to the
 * expected document(s) in this corpus (verified by the collision audit
 * below and by the integration test), so keyword mode can satisfy them;
 * the paraphrase cases drop every lexical anchor and are passable only by
 * semantic ranking — they are the embeddings arm's discriminators, and the
 * keyword-arm run is expected to miss some of them honestly.
 *
 * Usage: node generate.mjs [output-path]   (default: cases.json beside this
 * script). Exit 0 = written + all integrity checks passed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

// ------------------------------------------------------------ us states ---
// name, postal code, capital, admission year, nickname — public-domain facts.
const US_STATES = [
  ["Alabama", "AL", "Montgomery", 1819, "Yellowhammer State"],
  ["Alaska", "AK", "Juneau", 1959, "The Last Frontier"],
  ["Arizona", "AZ", "Phoenix", 1912, "Grand Canyon State"],
  ["Arkansas", "AR", "Little Rock", 1836, "The Natural State"],
  ["California", "CA", "Sacramento", 1850, "Golden State"],
  ["Colorado", "CO", "Denver", 1876, "Centennial State"],
  ["Connecticut", "CT", "Hartford", 1788, "Constitution State"],
  ["Delaware", "DE", "Dover", 1787, "The First State"],
  ["Florida", "FL", "Tallahassee", 1845, "Sunshine State"],
  ["Georgia", "GA", "Atlanta", 1788, "Peach State"],
  ["Hawaii", "HI", "Honolulu", 1959, "Aloha State"],
  ["Idaho", "ID", "Boise", 1890, "Gem State"],
  ["Illinois", "IL", "Springfield", 1818, "Prairie State"],
  ["Indiana", "IN", "Indianapolis", 1816, "Hoosier State"],
  ["Iowa", "IA", "Des Moines", 1846, "Hawkeye State"],
  ["Kansas", "KS", "Topeka", 1861, "Sunflower State"],
  ["Kentucky", "KY", "Frankfort", 1792, "Bluegrass State"],
  ["Louisiana", "LA", "Baton Rouge", 1812, "Pelican State"],
  ["Maine", "ME", "Augusta", 1820, "Pine Tree State"],
  ["Maryland", "MD", "Annapolis", 1788, "Old Line State"],
  ["Massachusetts", "MA", "Boston", 1788, "Bay State"],
  ["Michigan", "MI", "Lansing", 1837, "Great Lakes State"],
  ["Minnesota", "MN", "Saint Paul", 1858, "North Star State"],
  ["Mississippi", "MS", "Jackson", 1817, "Magnolia State"],
  ["Missouri", "MO", "Jefferson City", 1821, "Show Me State"],
  ["Montana", "MT", "Helena", 1889, "Treasure State"],
  ["Nebraska", "NE", "Lincoln", 1867, "Cornhusker State"],
  ["Nevada", "NV", "Carson City", 1864, "Silver State"],
  ["New Hampshire", "NH", "Concord", 1788, "Granite State"],
  ["New Jersey", "NJ", "Trenton", 1787, "Garden State"],
  ["New Mexico", "NM", "Santa Fe", 1912, "Land of Enchantment"],
  ["New York", "NY", "Albany", 1788, "Empire State"],
  ["North Carolina", "NC", "Raleigh", 1789, "Tar Heel State"],
  ["North Dakota", "ND", "Bismarck", 1889, "Peace Garden State"],
  ["Ohio", "OH", "Columbus", 1803, "Buckeye State"],
  ["Oklahoma", "OK", "Oklahoma City", 1907, "Sooner State"],
  ["Oregon", "OR", "Salem", 1859, "Beaver State"],
  ["Pennsylvania", "PA", "Harrisburg", 1787, "Keystone State"],
  ["Rhode Island", "RI", "Providence", 1790, "Ocean State"],
  ["South Carolina", "SC", "Columbia", 1788, "Palmetto State"],
  ["South Dakota", "SD", "Pierre", 1889, "Mount Rushmore State"],
  ["Tennessee", "TN", "Nashville", 1796, "Volunteer State"],
  ["Texas", "TX", "Austin", 1845, "Lone Star State"],
  ["Utah", "UT", "Salt Lake City", 1896, "Beehive State"],
  ["Vermont", "VT", "Montpelier", 1791, "Green Mountain State"],
  ["Virginia", "VA", "Richmond", 1788, "Old Dominion"],
  ["Washington", "WA", "Olympia", 1889, "Evergreen State"],
  ["West Virginia", "WV", "Charleston", 1863, "Mountain State"],
  ["Wisconsin", "WI", "Madison", 1848, "Badger State"],
  ["Wyoming", "WY", "Cheyenne", 1890, "Equality State"],
];

// ------------------------------------------------------------- elements ---
// IUPAC chemical elements 1-118: [name, symbol]. Atomic number = index + 1.
const ELEMENTS = [
  ["Hydrogen", "H"], ["Helium", "He"], ["Lithium", "Li"], ["Beryllium", "Be"],
  ["Boron", "B"], ["Carbon", "C"], ["Nitrogen", "N"], ["Oxygen", "O"],
  ["Fluorine", "F"], ["Neon", "Ne"], ["Sodium", "Na"], ["Magnesium", "Mg"],
  ["Aluminium", "Al"], ["Silicon", "Si"], ["Phosphorus", "P"], ["Sulfur", "S"],
  ["Chlorine", "Cl"], ["Argon", "Ar"], ["Potassium", "K"], ["Calcium", "Ca"],
  ["Scandium", "Sc"], ["Titanium", "Ti"], ["Vanadium", "V"], ["Chromium", "Cr"],
  ["Manganese", "Mn"], ["Iron", "Fe"], ["Cobalt", "Co"], ["Nickel", "Ni"],
  ["Copper", "Cu"], ["Zinc", "Zn"], ["Gallium", "Ga"], ["Germanium", "Ge"],
  ["Arsenic", "As"], ["Selenium", "Se"], ["Bromine", "Br"], ["Krypton", "Kr"],
  ["Rubidium", "Rb"], ["Strontium", "Sr"], ["Yttrium", "Y"], ["Zirconium", "Zr"],
  ["Niobium", "Nb"], ["Molybdenum", "Mo"], ["Technetium", "Tc"], ["Ruthenium", "Ru"],
  ["Rhodium", "Rh"], ["Palladium", "Pd"], ["Silver", "Ag"], ["Cadmium", "Cd"],
  ["Indium", "In"], ["Tin", "Sn"], ["Antimony", "Sb"], ["Tellurium", "Te"],
  ["Iodine", "I"], ["Xenon", "Xe"], ["Caesium", "Cs"], ["Barium", "Ba"],
  ["Lanthanum", "La"], ["Cerium", "Ce"], ["Praseodymium", "Pr"], ["Neodymium", "Nd"],
  ["Promethium", "Pm"], ["Samarium", "Sm"], ["Europium", "Eu"], ["Gadolinium", "Gd"],
  ["Terbium", "Tb"], ["Dysprosium", "Dy"], ["Holmium", "Ho"], ["Erbium", "Er"],
  ["Thulium", "Tm"], ["Ytterbium", "Yb"], ["Lutetium", "Lu"], ["Hafnium", "Hf"],
  ["Tantalum", "Ta"], ["Tungsten", "W"], ["Rhenium", "Re"], ["Osmium", "Os"],
  ["Iridium", "Ir"], ["Platinum", "Pt"], ["Gold", "Au"], ["Mercury", "Hg"],
  ["Thallium", "Tl"], ["Lead", "Pb"], ["Bismuth", "Bi"], ["Polonium", "Po"],
  ["Astatine", "At"], ["Radon", "Rn"], ["Francium", "Fr"], ["Radium", "Ra"],
  ["Actinium", "Ac"], ["Thorium", "Th"], ["Protactinium", "Pa"], ["Uranium", "U"],
  ["Neptunium", "Np"], ["Plutonium", "Pu"], ["Americium", "Am"], ["Curium", "Cm"],
  ["Berkelium", "Bk"], ["Californium", "Cf"], ["Einsteinium", "Es"], ["Fermium", "Fm"],
  ["Mendelevium", "Md"], ["Nobelium", "No"], ["Lawrencium", "Lr"], ["Rutherfordium", "Rf"],
  ["Dubnium", "Db"], ["Seaborgium", "Sg"], ["Bohrium", "Bh"], ["Hassium", "Hs"],
  ["Meitnerium", "Mt"], ["Darmstadtium", "Ds"], ["Roentgenium", "Rg"], ["Copernicium", "Cn"],
  ["Nihonium", "Nh"], ["Flerovium", "Fl"], ["Moscovium", "Mc"], ["Livermorium", "Lv"],
  ["Tennessine", "Ts"], ["Oganesson", "Og"],
];

// ------------------------------------------------------------ presidents ---
// [full name, ordinal, from, to, extra clause]. Ordinals 1-47 include both
// non-consecutive second terms (Grover Cleveland 24, Donald Trump 47).
const PRESIDENTS = [
  ["George Washington", 1, 1789, 1797, ""],
  ["John Adams", 2, 1797, 1801, ""],
  ["Thomas Jefferson", 3, 1801, 1809, ""],
  ["James Madison", 4, 1809, 1817, ""],
  ["James Monroe", 5, 1817, 1825, ""],
  ["John Quincy Adams", 6, 1825, 1829, ""],
  ["Andrew Jackson", 7, 1829, 1837, ""],
  ["Martin Van Buren", 8, 1837, 1841, ""],
  ["William Henry Harrison", 9, 1841, 1841, "He died in office in 1841."],
  ["John Tyler", 10, 1841, 1845, ""],
  ["James K. Polk", 11, 1845, 1849, ""],
  ["Zachary Taylor", 12, 1849, 1850, "He died in office in 1850."],
  ["Millard Fillmore", 13, 1850, 1853, ""],
  ["Franklin Pierce", 14, 1853, 1857, ""],
  ["James Buchanan", 15, 1857, 1861, ""],
  ["Abraham Lincoln", 16, 1861, 1865, "He died in office in 1865."],
  ["Andrew Johnson", 17, 1865, 1869, ""],
  ["Ulysses S. Grant", 18, 1869, 1877, ""],
  ["Rutherford B. Hayes", 19, 1877, 1881, ""],
  ["James A. Garfield", 20, 1881, 1881, "He died in office in 1881."],
  ["Chester A. Arthur", 21, 1881, 1885, ""],
  ["Grover Cleveland", 22, 1885, 1889, ""],
  ["Benjamin Harrison", 23, 1889, 1893, ""],
  ["Grover Cleveland", 24, 1893, 1897, "This was his second, non-consecutive term."],
  ["William McKinley", 25, 1897, 1901, "He died in office in 1901."],
  ["Theodore Roosevelt", 26, 1901, 1909, ""],
  ["William Howard Taft", 27, 1909, 1913, ""],
  ["Woodrow Wilson", 28, 1913, 1921, ""],
  ["Warren G. Harding", 29, 1921, 1923, "He died in office in 1923."],
  ["Calvin Coolidge", 30, 1923, 1929, ""],
  ["Herbert Hoover", 31, 1929, 1933, ""],
  ["Franklin D. Roosevelt", 32, 1933, 1945, "He died in office in 1945."],
  ["Harry S. Truman", 33, 1945, 1953, ""],
  ["Dwight D. Eisenhower", 34, 1953, 1961, ""],
  ["John F. Kennedy", 35, 1961, 1963, "He died in office in 1963."],
  ["Lyndon B. Johnson", 36, 1963, 1969, ""],
  ["Richard Nixon", 37, 1969, 1974, "He resigned from office in 1974."],
  ["Gerald Ford", 38, 1974, 1977, ""],
  ["Jimmy Carter", 39, 1977, 1981, ""],
  ["Ronald Reagan", 40, 1981, 1989, ""],
  ["George H. W. Bush", 41, 1989, 1993, ""],
  ["Bill Clinton", 42, 1993, 2001, ""],
  ["George W. Bush", 43, 2001, 2009, ""],
  ["Barack Obama", 44, 2009, 2017, ""],
  ["Donald Trump", 45, 2017, 2021, ""],
  ["Joe Biden", 46, 2021, 2025, ""],
  ["Donald Trump", 47, 2025, 2029, "This is his second, non-consecutive term."],
];

// ------------------------------------------------------------ shakespeare --
// [title, folio genre or null, fact clause]. Genre = First Folio (1623)
// classification; null = play outside the Folio's three-genre pages.
const SHAKESPEARE = [
  ["The Tempest", "comedies", "It is set on a remote island and features Prospero."],
  ["The Two Gentlemen of Verona", "comedies", "It is set partly in Verona and Milan."],
  ["The Merry Wives of Windsor", "comedies", "It features Sir John Falstaff in a bourgeois town setting."],
  ["Measure for Measure", "comedies", "It is set in Vienna."],
  ["The Comedy of Errors", "comedies", "It centers on two sets of identical twins separated by shipwreck."],
  ["Much Ado About Nothing", "comedies", "It features the witty sparring of Beatrice and Benedick."],
  ["Love's Labour's Lost", "comedies", "It follows four young men who vow to forswear women."],
  ["A Midsummer Night's Dream", "comedies", "It features the fairy king Oberon and the trickster Puck."],
  ["The Merchant of Venice", "comedies", "It is set in Venice and features the moneylender Shylock."],
  ["As You Like It", "comedies", "Most of it is set in the Forest of Arden."],
  ["The Taming of the Shrew", "comedies", "It centers on the courtship of the headstrong Katherina."],
  ["All's Well That Ends Well", "comedies", "It follows Helen's pursuit of Bertram."],
  ["Twelfth Night", "comedies", "It features the shipwrecked twins Viola and Sebastian."],
  ["The Winter's Tale", "comedies", "It moves from Sicilia to a Bohemian coastline."],
  ["King John", "histories", "It dramatizes the reign of King John of England."],
  ["Richard II", "histories", "It dramatizes the downfall of King Richard II of England."],
  ["Henry IV, Part 1", "histories", "It features Prince Hal and Sir John Falstaff."],
  ["Henry IV, Part 2", "histories", "It continues the story of Prince Hal toward the crown."],
  ["Henry V", "histories", "It dramatizes the Battle of Agincourt in 1415."],
  ["Henry VI, Part 1", "histories", "It covers the loss of England's French territories."],
  ["Henry VI, Part 2", "histories", "It dramatizes the breakdown of noble order in England."],
  ["Henry VI, Part 3", "histories", "It dramatizes the Wars of the Roses."],
  ["Richard III", "histories", "It dramatizes the rise and fall of King Richard III of England."],
  ["Henry VIII", "histories", "It dramatizes the reign of King Henry VIII of England."],
  ["Troilus and Cressida", "tragedies", "It is set during the Trojan War."],
  ["Coriolanus", "tragedies", "It centers on the Roman general Caius Marcius Coriolanus."],
  ["Titus Andronicus", "tragedies", "It is a revenge tragedy set in the late Roman Empire."],
  ["Romeo and Juliet", "tragedies", "It is set in Verona and centers on two young lovers from feuding families."],
  ["Timon of Athens", "tragedies", "It centers on the ruin of an Athenian misanthrope."],
  ["Julius Caesar", "tragedies", "It dramatizes the assassination of Julius Caesar in Rome."],
  ["Macbeth", "tragedies", "It is set in Scotland and follows Macbeth's bloody rise to the throne."],
  ["Hamlet", "tragedies", "It is set in Denmark and centers on Prince Hamlet of Denmark."],
  ["King Lear", "tragedies", "It centers on an aging British king who divides his kingdom among his daughters."],
  ["Othello", "tragedies", "It is set between Venice and Cyprus and centers on Othello and Iago."],
  ["Antony and Cleopatra", "tragedies", "It is set between Rome and Egypt and centers on Mark Antony and Cleopatra."],
  ["Cymbeline", "tragedies", "Modern editors often class it among the late romances."],
  ["Pericles, Prince of Tyre", null, "It was first published in 1609 and is not in the First Folio."],
  ["The Two Noble Kinsmen", null, "It was first published in 1634 and is attributed to William Shakespeare and John Fletcher."],
];

// ----------------------------------------------------------------- nato ---
const NATO = [
  ["Alfa", "A"], ["Bravo", "B"], ["Charlie", "C"], ["Delta", "D"],
  ["Echo", "E"], ["Foxtrot", "F"], ["Golf", "G"], ["Hotel", "H"],
  ["India", "I"], ["Juliett", "J"], ["Kilo", "K"], ["Lima", "L"],
  ["Mike", "M"], ["November", "N"], ["Oscar", "O"], ["Papa", "P"],
  ["Quebec", "Q"], ["Romeo", "R"], ["Sierra", "S"], ["Tango", "T"],
  ["Uniform", "U"], ["Victor", "V"], ["Whiskey", "W"], ["X-ray", "X"],
  ["Yankee", "Y"], ["Zulu", "Z"],
];

// ---------------------------------------------------------------- greek ---
const GREEK = [
  "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta",
  "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi",
  "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
];

const ORDINALS = [
  "first", "second", "third", "fourth", "fifth", "sixth", "seventh",
  "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth",
  "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth",
  "nineteenth", "twentieth", "twenty-first", "twenty-second",
  "twenty-third", "twenty-fourth",
];

// --------------------------------------------------------- solar system ---
const SOLAR = [
  ["Mercury", "Mercury is the smallest planet in the solar system and the closest to the Sun."],
  ["Venus", "Venus is the hottest planet in the solar system, wrapped in a thick carbon dioxide atmosphere."],
  ["Earth", "Earth is the only known planet with liquid water oceans and life."],
  ["Mars", "Mars is the red planet, colored by iron oxide dust."],
  ["Jupiter", "Jupiter is the largest planet in the solar system and carries the Great Red Spot storm."],
  ["Saturn", "Saturn is famous for its bright ring system and is the least dense planet."],
  ["Uranus", "Uranus is an ice giant that rotates almost on its side."],
  ["Neptune", "Neptune is the farthest planet from the Sun and has the strongest winds in the solar system."],
  ["Ceres", "Ceres is a dwarf planet and the largest object in the asteroid belt."],
  ["Pluto", "Pluto is a dwarf planet, reclassified from the ninth planet by the IAU in 2006."],
  ["Haumea", "Haumea is an elongated dwarf planet that spins faster than any other large body in the solar system."],
  ["Makemake", "Makemake is a dwarf planet in the Kuiper Belt beyond Neptune."],
  ["Eris", "Eris is a dwarf planet more massive than Pluto; its discovery in 2005 prompted Pluto's reclassification."],
];

// ------------------------------------------------------- document build ---

function slug(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildSeed() {
  const docs = [];

  // `domain` must satisfy the write API's enum (person, event, concept,
  // message, config, raw_note, lesson, completed, prd): presidents map to
  // `person`, all other reference tables to `concept`.
  for (const [name, abbr, capital, year, nickname] of US_STATES) {
    docs.push({
      key: `/reference/us-states/${slug(name)}`,
      domain: "concept",
      content:
        `${name} is a US state with the postal abbreviation ${abbr}. ` +
        `Its capital is ${capital}, and it was admitted to the Union in ${year}. ` +
        `Its nickname is the ${nickname}.`,
    });
  }

  ELEMENTS.forEach(([name, symbol], i) => {
    docs.push({
      key: `/reference/elements/${slug(name)}`,
      domain: "concept",
      content: `${name} is a chemical element with the symbol ${symbol} and atomic number ${i + 1}.`,
    });
  });

  for (const [name, ordinal, from, to, extra] of PRESIDENTS) {
    docs.push({
      key: `/reference/us-presidents/${String(ordinal).padStart(2, "0")}-${slug(name)}`,
      domain: "person",
      content:
        `${name} was the ${ordinal}${ordinal === 1 ? "st" : ordinal === 2 ? "nd" : ordinal === 3 ? "rd" : "th"} president of the United States, serving from ${from} to ${to}.` +
        (extra ? ` ${extra}` : ""),
    });
  }

  for (const [title, genre, fact] of SHAKESPEARE) {
    const classification = genre
      ? `classified as one of the ${genre} in the First Folio of 1623`
      : "first published in quarto and not included in the First Folio of 1623";
    docs.push({
      key: `/reference/shakespeare/${slug(title)}`,
      domain: "concept",
      content: `${title} is a play by William Shakespeare, ${classification}. ${fact}`,
    });
  }

  for (const [word, letter] of NATO) {
    docs.push({
      key: `/reference/nato-alphabet/${slug(word)}`,
      domain: "concept",
      content: `${word} is the NATO phonetic alphabet code word for the letter ${letter}.`,
    });
  }

  GREEK.forEach((name, i) => {
    docs.push({
      key: `/reference/greek-alphabet/${slug(name)}`,
      domain: "concept",
      content: `${name} is the ${ORDINALS[i]} letter of the Greek alphabet.`,
    });
  });

  for (const [name, fact] of SOLAR) {
    docs.push({
      key: `/reference/solar-system/${slug(name)}`,
      domain: "concept",
      content: fact,
    });
  }

  return docs;
}

// ------------------------------------------------------------- the cases --
// Keys cases: distinctive tokens unique to the target doc(s) in this corpus.
// Paraphrase cases (P): no lexical anchor in the target content — the
// embeddings arm's discriminators. Refusals: absent-topic and stopword-only.
const CASES = [
  {
    id: 1,
    query: "Sacramento",
    expectKeys: ["/reference/us-states/california"],
    note: "State capital token; unique to the California document in this corpus.",
  },
  {
    id: 2,
    query: "Phoenix",
    expectKeys: ["/reference/us-states/arizona"],
  },
  {
    id: 3,
    query: "Lone Star State",
    expectKeys: ["/reference/us-states/texas"],
    note: "Nickname phrase; unique to the Texas document.",
  },
  {
    id: 4,
    query: "Empire State",
    expectKeys: ["/reference/us-states/new-york"],
  },
  {
    id: 5,
    query: "Hoosier State",
    expectKeys: ["/reference/us-states/indiana"],
  },
  {
    id: 6,
    query: "Baton Rouge",
    expectKeys: ["/reference/us-states/louisiana"],
  },
  {
    id: 7,
    query: "Tungsten",
    expectKeys: ["/reference/elements/tungsten"],
    note: "Element-name token; the document also carries the symbol W.",
  },
  {
    id: 8,
    query: "Chromium",
    expectKeys: ["/reference/elements/chromium"],
  },
  {
    id: 9,
    query: "Ulysses S. Grant",
    expectKeys: ["/reference/us-presidents/18-ulysses-s-grant"],
    note: "Full-name AND case; 'Grant' appears in no other document.",
  },
  {
    id: 10,
    query: "Harry S. Truman",
    expectKeys: ["/reference/us-presidents/33-harry-s-truman"],
  },
  {
    id: 11,
    query: "Andrew Johnson",
    expectKeys: ["/reference/us-presidents/17-andrew-johnson"],
    note: "Two-token AND disambiguation: 'Andrew' also matches Jackson, 'Johnson' also matches Lyndon B. Johnson; only this document carries both.",
  },
  {
    id: 12,
    query: "Grover Cleveland",
    expectKeys: [
      "/reference/us-presidents/22-grover-cleveland",
      "/reference/us-presidents/24-grover-cleveland",
    ],
    note: "Both presidencies of the same person are correct answers.",
  },
  {
    id: 13,
    query: "Hamlet",
    expectKeys: ["/reference/shakespeare/hamlet"],
  },
  {
    id: 14,
    query: "Shakespeare play set in Denmark",
    expectKeys: ["/reference/shakespeare/hamlet"],
    note: "AND case: 'Shakespeare' matches all 38 play documents; 'Denmark' only the Hamlet document.",
  },
  {
    id: 15,
    query: "omicron",
    expectKeys: ["/reference/greek-alphabet/omicron"],
  },
  {
    id: 16,
    query: "Juliett",
    expectKeys: ["/reference/nato-alphabet/juliett"],
    note: "Double-t NATO spelling; distinguishes it from Shakespeare's Juliet.",
  },
  {
    id: 17,
    query: "Quebec",
    expectKeys: ["/reference/nato-alphabet/quebec"],
  },
  {
    id: 18,
    query: "the largest planet in the solar system",
    expectKeys: ["/reference/solar-system/jupiter"],
    note: "'largest' is unique to the Jupiter document in this corpus.",
  },
  {
    id: 19,
    query: "the red planet",
    expectKeys: ["/reference/solar-system/mars"],
  },
  {
    id: 20,
    query: "Pluto",
    expectKeys: ["/reference/solar-system/pluto"],
    note: "Must return the dwarf-planet document, not any state or president document.",
  },

  // ---- paraphrase cases: no content token anchors; the embeddings arm's
  // discriminators. The keyword-arm run is expected to miss these honestly.
  {
    id: 21,
    query: "president during the American Civil War",
    expectKeys: ["/reference/us-presidents/16-abraham-lincoln"],
    note: "Paraphrase: the Lincoln document carries only the term years 1861-1865, no war tokens.",
  },
  {
    id: 22,
    query: "element used in light bulb filaments",
    expectKeys: ["/reference/elements/tungsten"],
    note: "Paraphrase: no filament token anywhere in the corpus.",
  },
  {
    id: 23,
    query: "a precious yellow metal",
    expectKeys: ["/reference/elements/gold"],
    note: "Paraphrase: element documents carry only name, symbol and atomic number.",
  },
  {
    id: 24,
    query: "play about two young lovers from feuding families",
    expectKeys: ["/reference/shakespeare/romeo-and-juliet"],
    note: "Paraphrase: the document says 'two young lovers from feuding families' only partially; still semantically closest.",
  },
  {
    id: 25,
    query: "the president who quit the presidency",
    expectKeys: ["/reference/us-presidents/37-richard-nixon"],
    note: "Paraphrase: the document says 'resigned', the query says 'quit'.",
  },
  {
    id: 26,
    query: "the densest sounding planet with famous rings",
    expectKeys: ["/reference/solar-system/saturn"],
    note: "Paraphrase over 'least dense' and 'bright ring system'.",
  },

  // ---- refusals: nothing in this corpus can answer these honestly.
  {
    id: 27,
    query: "qxzzvpp",
    expectRefusal: true,
    note: "Gibberish must refuse.",
  },
  {
    id: 28,
    query: "kilimanjaro",
    expectRefusal: true,
    note: "Real word, absent topic: Africa's highest mountain is not in this corpus.",
  },
  {
    id: 29,
    query: "blockchain",
    expectRefusal: true,
    note: "Modern topical term absent from these reference documents.",
  },
  {
    id: 30,
    query: "the and of",
    expectRefusal: true,
    note: "Stopword-only query: nothing to match; a correct surface refuses.",
  },
];

// ----------------------------------------------------------- integrity ---

function fail(message) {
  console.error(`GENERATOR INTEGRITY FAILURE: ${message}`);
  process.exit(2);
}

function integrityCheck(seed, cases) {
  if (seed.length < 300)
    fail(`corpus has ${seed.length} documents; multi-hundred requires >= 300`);
  const keys = new Set();
  for (const d of seed) {
    if (keys.has(d.key)) fail(`duplicate seed key: ${d.key}`);
    if (!d.key.startsWith("/")) fail(`seed key not path-like: ${d.key}`);
    if (!d.domain || typeof d.content !== "string" || !d.content.trim())
      fail(`bad document: ${d.key}`);
    keys.add(d.key);
  }
  // Corpus-wide token index for the collision audit below. Values are
  // deduped per document: a token counts the DOCS that carry it, not the
  // occurrences (key slug + content would otherwise double-count).
  const tokensOf = (text) =>
    text.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);
  const docsByToken = new Map();
  for (const d of seed) {
    for (const t of new Set(tokensOf(`${d.key} ${d.content}`))) {
      if (!docsByToken.has(t)) docsByToken.set(t, new Set());
      docsByToken.get(t).add(d.key);
    }
  }
  const ids = new Set();
  const warnings = [];
  for (const c of cases) {
    if (ids.has(c.id)) fail(`duplicate case id: ${c.id}`);
    ids.add(c.id);
    const hasKeys = Array.isArray(c.expectKeys);
    if (hasKeys === (c.expectRefusal === true))
      fail(`case ${c.id}: exactly one of expectKeys/expectRefusal required`);
    if (hasKeys) {
      for (const k of c.expectKeys)
        if (!keys.has(k)) fail(`case ${c.id} expects unplanted key: ${k}`);
    }
    // Audit: which documents carry each query token? Print, don't fail —
    // paraphrase cases are SUPPOSED to collide with many documents.
    const hit = new Map();
    for (const t of tokensOf(c.query)) {
      const n = docsByToken.get(t)?.size ?? 0;
      if (n <= 3) hit.set(t, n);
    }
    if (hit.size > 0) {
      warnings.push(
        `case ${c.id} q=${JSON.stringify(c.query)} distinctive tokens: ` +
          [...hit].map(([t, n]) => `${t}(${n})`).join(", "),
      );
    } else {
      warnings.push(
        `case ${c.id} q=${JSON.stringify(c.query)} NO distinctive tokens (pure paraphrase/refusal)`,
      );
    }
  }
  if (ELEMENTS.length !== 118) fail(`elements table has ${ELEMENTS.length} rows`);
  if (new Set(ELEMENTS.map(([, s]) => s)).size !== 118)
    fail("duplicate element symbol");
  if (new Set(ELEMENTS.map(([n]) => n)).size !== 118)
    fail("duplicate element name");
  if (US_STATES.length !== 50) fail(`states table has ${US_STATES.length} rows`);
  if (PRESIDENTS.length !== 47) fail(`presidents table has ${PRESIDENTS.length} rows`);
  if (SHAKESPEARE.length !== 38) fail(`shakespeare table has ${SHAKESPEARE.length} rows`);
  if (NATO.length !== 26) fail(`nato table has ${NATO.length} rows`);
  if (GREEK.length !== 24) fail(`greek table has ${GREEK.length} rows`);
  if (ORDINALS.length !== 24) fail(`ordinals table has ${ORDINALS.length} rows`);
  if (SOLAR.length !== 13) fail(`solar table has ${SOLAR.length} rows`);
  return warnings;
}

function main() {
  const outPath =
    process.argv[2] ?? path.join(SCRIPT_DIR, "cases.json");
  const seed = buildSeed();
  const warnings = integrityCheck(seed, CASES);
  const fixture = {
    version: 1,
    fixture:
      "DBR-004 reference-facts recall corpus — 316 public-domain reference documents (50 US states, 118 chemical elements, 47 US presidencies, 38 Shakespeare plays, 26 NATO code words, 24 Greek letters, 13 solar-system bodies) with a 30-case benchmark",
    namespace: "reference-facts",
    description:
      "Multi-hundred-memory recall benchmark corpus (DBR-004). Documents are short public-domain factual statements generated deterministically by generate.mjs in this directory; the committed cases.json is that generator's byte-exact output, so a fresh checkout reproduces the corpus without running it. expectKeys cases query tokens unique to the target document; paraphrase cases (21-26) drop every lexical anchor and are passable only by semantic ranking; refusal cases (27-30) expect an empty result. Runs against scripts/recall-benchmark/run.mjs via --scratch or --base-url --seed.",
    seed,
    cases: CASES,
  };
  fs.writeFileSync(outPath, JSON.stringify(fixture, null, 2) + "\n", "utf8");
  for (const w of warnings) console.error(`audit: ${w}`);
  console.error(
    `wrote ${outPath}: ${seed.length} seed documents, ${CASES.length} cases ` +
      `(${CASES.filter((c) => c.expectKeys).length} keys / ${CASES.filter((c) => c.expectRefusal).length} refusals)`,
  );
}

main();
