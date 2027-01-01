/* Kitchen — the pure core: parsing, layout, quantities, scaling, naming.

   WHY A SECOND FILE (25 Sep 2026, PR 6a). Everything here is a function of its
   arguments: no DOM, no cache, no Supabase. Until today it lived inside
   index.html, so every test of it had to boot a browser, and the shopping-list
   release (PR 6b) rewrites exactly these functions. Here they load in Node in
   milliseconds (test/core.test.js) as well as in the page.
   docs/REVIEW-ARCHITECTURE-FINDINGS.md §1 answer 6 made the case: split by
   testability, not by size, and only when the pure logic is next rewritten.

   Moved verbatim — comments and all — from index.html, in the order below.
   The behaviour of the app did not change; the 236 smoke checks were the proof.

   Two rules keep the split honest, and test/core.test.js enforces both:
   - nothing in here touches document, window, cache or state;
   - nothing in here is also defined in index.html, where a second copy would
     silently win and the two would drift.

   Nothing is read from outside. Until 10 Dec 2026 computeColumns read the flow
   table's colour set (PALETTE, MERGE_COLOR) from the page; those were Classic's,
   and Modernist draws a box by its kind in CSS (docs/PLAN-MODERNIST-ONLY.md).

   VERSIONED WITH index.html. GitHub Pages caches both files for up to ten
   minutes, independently, so for a short while after a deploy a device can
   hold a new index.html and an old core.js or the other way round. The page
   compares KITCHEN_CORE_VERSION with the version it was built for and asks
   for a reload rather than run on a mismatched pair. Bump both together. */
const KITCHEN_CORE_VERSION = '2027-01-01.2';


/* ======================= quantity split ======================= */

/* The leading quantity of an ingredient line, split from the rest.

   A NUMBER is a whole number or decimal ("2", "1.5"), a fraction ("1/2"),
   a mixed number ("1 1/2"), or a digit with a vulgar fraction ("1½",
   "1 ½", "½"). The mixed forms are tried first: before 22 Sep the pattern
   stopped at the first space, so "1 3/4 tbsp" was read as 1 and scaled to
   "2 3/4 tbsp" instead of "3 1/2 tbsp" — a wrong amount in front of the
   cook, measured on 3 lines of the real library.

   Around the number it also takes "up to", a range ("3-4", "3–4",
   "3 to 4") and a pack count ("3 x 125 g"), which before were no
   quantity at all, so those lines were never scaled or totalled
   (docs/REVIEW-INGREDIENT-MATCHING-FINDINGS.md §2.2).

   DELIBERATELY NUMBERS AND MEASURES ONLY. Count words (pinch, clove, bunch)
   are a shopping-list matter, since every name that changes re-keys a tick.
   Scaling still meets them as the first word of the rest, and since 12 Oct
   2026 (the October review's F45) treats a pinch, dash or handful there as
   scaleRecipeSyntax explains. The unit
   list gains only the long spellings normalizeUnit already maps
   ("grams", "litre"), which were unreachable before. */
const QTY_NUM = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?\\s?[¼½¾⅓⅔⅛⅜⅝⅞]|\\d+(?:\\.\\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞])';
const QTY_UNIT = '(?:g|kg|ml|l|cups?|tsp|tbsp|teaspoons?|tablespoons?|oz|lb|grams?|grammes?|kilos?|kgs|kilograms?|millilitres?|milliliters?|litres?|liters?)';
const QTY_RE = new RegExp('^((?:up to\\s+)?' + QTY_NUM +
  '(?:\\s*(?:-|–|—|\\s+to\\s+)\\s*' + QTY_NUM + ')?' +
  '(?:\\s*x\\s*' + QTY_NUM + ')?' +
  '(?:\\s?' + QTY_UNIT + ')?)\\s+(.*)$', 'i');
function splitQty(line){
  const m = line.match(QTY_RE);
  if(m && m[2]) return {qty:m[1].trim(), rest:m[2].trim()};
  return {qty:'', rest:line};
}


/* ======================= tags ======================= */

function parseTags(tagsRaw){
  const tags = {course:'', keywords:[]};
  if(!tagsRaw) return tags;
  tagsRaw.split(',').forEach(part=>{
    const idx = part.indexOf('=');
    if(idx===-1){
      const kw = part.trim();
      if(kw) tags.keywords.push(kw);
      return;
    }
    const k = part.slice(0,idx).trim().toLowerCase();
    const v = part.slice(idx+1).trim();
    if(!v) return;
    if(k==='course') tags.course = v;
    // Any other key (including old "occasion=" and "protein=" syntax from
    // before those were removed as separate fields) falls through as a
    // plain keyword — its value still matters even though neither exists
    // as its own field any more.
    else tags.keywords.push(v);
  });
  return tags;
}


/* ======================= step durations ======================= */

/* ------------------------------- Per-stage timing (POC) -------------------------------
   Optional duration on a MERGE line, written as a trailing bracket:
     [8 min]        -> fixed:   {min:8,  max:8,  openEnded:false}
     [10-15 min]    -> range:   {min:10, max:15, openEnded:false}
     [until done]   -> open-ended, deliberately no numbers at all:
                       {min:null, max:null, openEnded:true}
   No bracket at all (the overwhelming majority of existing recipes,
   including everything converted before this POC) -> duration: null,
   meaning "unknown," not "zero." Treated differently downstream from
   openEnded: null means the recipe simply hasn't been given timing data;
   openEnded means it HAS been considered and is genuinely indeterminate
   ("boil until the liquid's evaporated" has no fixed answer — pretending
   otherwise with a made-up number would be actively misleading for
   sequencing multiple recipes to finish together). Both cases mean
   "can't be used to calculate a starting time," but they're not the same
   fact, and the ordering UI needs to be honest about which one it's
   looking at rather than silently treating "no data yet" and "no fixed
   answer" as identical.

   Seconds, minutes and hours are read; minutes are the unit inside. If the bracket
   isn't recognisable as a number/range/"until", it's left alone — the whole
   original label just keeps whatever text was in the brackets, and duration
   stays null. A recipe author fumbling the format shouldn't lose their step
   label over it.

   readBracketDuration below is this reading and nothing else; extractStepDuration, after it, adds the one thing a bracket can say
   besides how long (that the step looks after itself). */
function readBracketDuration(rawLabel){
  const m = rawLabel.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
  if(!m) return { label: rawLabel, duration: null };

  const before = m[1].trim();
  const bracket = m[2].trim().toLowerCase();

  /* Deliberately narrow: only phrases that are clearly stating a
     duration is open-ended ("until X", "till X") count. A bare "to" was
     initially included to also catch "cook to done" style phrasing, but
     that's too loose — it also matches non-duration brackets like
     "[to taste]", wrongly treating a seasoning note as a timing
     statement. Better to under-detect (leave it as unrecognised, label
     kept intact) than to silently mis-detect a duration where there
     isn't one. */
  if(/^(?:until|till)\b/.test(bracket)){
    return { label: before, duration: { min:null, max:null, openEnded:true } };
  }
  /* Exact matches, not prefixes — unlike until/till above, these are whole
     words the conversion instructions ask for verbatim, so there's no
     "cook to done"-style phrase to accidentally widen into. A genuinely
     zero-length step (plating, a final stir, a garnish) is a real timing
     fact, distinct from a step whose length just wasn't recorded — see
     the "instantaneous" comment on computeTimeline below, which this
     completes: a truly instant step gets duration 0, not the default
     filler. */
  if(bracket === 'instant'){
    return { label: before, duration: { min:0, max:0, openEnded:false, instant:true } };
  }
  /* An overnight (or similarly long, unattended) step is a real timing
     decision too, but plotting 8-12 hours literally would dwarf every
     other step on a shared same-session cooking timeline and make it
     useless — so this rides the same DEFAULT_STEP_MINUTES filler as
     open-ended below, badged distinctly rather than measured. */
  if(bracket === 'overnight'){
    return { label: before, duration: { min:null, max:null, openEnded:true, overnight:true, handsOff:true } };
  }
  /* Everything below is "a number with a unit", so the unit vocabulary and
     the dash live in one place rather than being restated per pattern.

     Seconds are here because a 30-second step is a real thing a recipe
     says ("cook the garlic 30 sec") and the only way to write it without
     them is `[0.5 min]`, which nobody writes. Minutes stay the internal
     unit, so seconds arrive as a fraction — 30 sec is 0.5, not 30.

     DASH matters more than it looks: a range is the one place a converter
     naturally reaches for an en dash, because that's what a range is
     typographically. An ASCII-only pattern read `[4–5 min]` as an
     unrecognised bracket and left it sitting in the step label as raw
     text — the same visible-bracket failure `[instant]` caused before it
     was understood. Accepting the dash family costs nothing: the
     characters are unambiguous between two numbers. */
  const UNIT = '(sec|secs|seconds?|min|mins|minutes?|m|hrs?|hours?|h)';
  const DASH = '[-\\u2010-\\u2015]';
  const unitMultiplier = u => /^h/.test(u) ? 60 : /^s/.test(u) ? 1/60 : 1;

  /* A compound "1 hr 30" is how the TIME: field is already written, so a
     step duration gets written the same way sooner or later. Checked
     before the plain patterns because neither would match it — it would
     otherwise fall through to unrecognised. */
  const compound = bracket.match(new RegExp(`^~?\\s*(\\d+)\\s*(?:hrs?|hours?|h)\\s*(\\d+)\\s*(?:mins?|minutes?|m)?$`));
  if(compound){
    const n = parseInt(compound[1],10) * 60 + parseInt(compound[2],10);
    return { label: before, duration: { min:n, max:n, openEnded:false } };
  }
  const range = bracket.match(new RegExp(`^~?\\s*(\\d+(?:\\.\\d+)?)\\s*${DASH}\\s*(\\d+(?:\\.\\d+)?)\\s*${UNIT}?$`));
  if(range){
    const mult = unitMultiplier((range[3]||'').toLowerCase()); // hours -> minutes internally, so all downstream maths is one unit
    const a = parseFloat(range[1]) * mult, b = parseFloat(range[2]) * mult;
    return { label: before, duration: { min: Math.min(a,b), max: Math.max(a,b), openEnded:false } };
  }
  const fixed = bracket.match(new RegExp(`^~?\\s*(\\d+(?:\\.\\d+)?)\\s*${UNIT}?$`));
  if(fixed){
    const n = parseFloat(fixed[1]) * unitMultiplier((fixed[2]||'').toLowerCase());
    return { label: before, duration: { min:n, max:n, openEnded:false } };
  }
  // Bracket present but not recognised as a duration — leave the label
  // and bracket exactly as written rather than silently dropping content
  // the author may have meant as something else (an aside, a brand name).
  return { label: rawLabel, duration: null };
}

/* HANDS OFF (docs/PLAN-RUN-SHEET.md §3, 23 Oct 2026): a step that looks after itself once it is going says so inside its duration
   bracket, after a comma: `[25 min, hands off]`, `[40-50 min, hands off]`, `[until set, hands off]`. Hands on is the default and
   is written as nothing, so a recipe that never says it reads exactly as it did. What this accepts, in order:
     - a trailing `, hands off` (any case, `hands-off` too, spacing free) is split off first, and what is left is read exactly as
       it always was, by readBracketDuration; the result is that duration with `handsOff: true`, nothing else changed (so scaling,
       the timeline's sums and formatDuration are untouched);
     - after a number, a range, a compound (`1 hr 30`), `until …` and `overnight`;
     - NOT after `instant`: a step that takes no time has nothing to look after, so `[instant, hands off]` is left unrecognised,
       and the bracket shows as text and is reported by test/validate-recipes.js, as any other mistake is;
     - `[hands off]` with no duration is not a duration either: every MERGE still needs a time;
     - `[overnight]` is hands off by itself (readBracketDuration), so `[overnight, hands off]` says the same thing twice.
   No bracket in the library had a comma when this was written, so nothing already written can mean something else. A copy of the
   app from before this reads such a bracket as unrecognised and loses the step's time, which is why the app moves first and
   recipes are marked only after every device has reloaded. */
const HANDS_OFF_TAIL = /^(.+?)\s*,\s*hands(?:\s+|\s*-\s*)off$/i;
function extractStepDuration(rawLabel){
  const m = rawLabel.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
  const off = m && m[2].trim().match(HANDS_OFF_TAIL);
  if(!off) return readBracketDuration(rawLabel);
  const read = readBracketDuration(`${m[1]} [${off[1]}]`);
  if(!read.duration || read.duration.instant) return { label: rawLabel, duration: null };
  return { label: read.label, duration: { ...read.duration, handsOff: true } };
}


/* ======================= parser, header lines, scaling, layout, timeline ======================= */

/* SPLIT (issue #261, 1 Jan 2027): one thing divided into parts that different steps use, `SPLIT eggs -> yolks, whites: separate
   the eggs [instant]`. One input (a GROUP or a step's output), two or more outputs, each then a handle like any other. Read only
   when written in full, arrow and all: an ingredient line may begin with the word ("split peas, to serve"). The one pattern for
   every function that walks the text, so they cannot disagree about where a GROUP ends. */
const SPLIT_LINE = /^SPLIT\s+(\w+)\s*->\s*(\w+(?:\s*,\s*\w+)+)\s*:\s*(.+)$/i;
/* Meant as one and not written as one: an arrow of some kind, or the word in capitals and a colon. */
const SPLIT_SHAPE = /^(?:[Ss]plit|SPLIT)\b.*[>→]|^SPLIT\b.*:/;
function parseRecipe(text){
  const rawLines = String(text||'').split('\n');
  let title='', source='', sourceUrl='', imageUrl='', time='', servings='', equipment='', tagsRaw='', setup=[], groups=[], stages=[];
  /* NOTES is now structured into named subsections — Variations/Storing/
     Freezing/Tips — rather than one flat list, per the 14 Aug decision.
     `general` is the fallback bucket: anything under a bare NOTES: with
     no subheading (including every recipe converted before this change)
     still lands here unchanged, so nothing existing breaks or needs
     migrating — it's additive, not a replacement for the old format. */
  let notes = {general:[], variations:[], storing:[], freezing:[], tips:[]};
  let mode='', currentGroup=null, currentStage=null;
  /* Lines the parser reads past, reported rather than lost (since 28 Sep,
     PR 6c-1; docs/REVIEW-ARCHITECTURE-FINDINGS.md §2). A GROUP with a
     hyphen in its handle or a MERGE with a Unicode arrow used to vanish
     and the recipe rendered as though it had never been written; only
     validate-recipes.js, run on a batch, could see it. Nothing here changes
     what is parsed: a line that fell into a group before still does. */
  const unread = [];
  const KEYWORD_LINE = /^(GROUP|STAGE|MERGE)\b/i;
  /* In STEPS or NOTES a line is prose, so the loose test above flagged "Merge
     well before serving" and "Stage the toppings first", and validate-recipes.js
     then held the recipe back (the October review's F17). There, only a line
     written in the syntax's own shape counts: the keyword in capitals, a GROUP or
     STAGE ending in a colon, a MERGE with an arrow of some kind. STEPS comes
     before the first GROUP, so a misspelt `GROUP a-b:` straight after the steps
     still lands here and must still be reported. */
  const KEYWORD_SHAPE = /^(GROUP\s+\S[^:]*:\s*$|STAGE\b[^:]*:\s*$|MERGE\s.*[>→])/;
  for(const raw of rawLines){
    const line = raw.trim();
    if(line==='') continue;
    let m;
    if(m = line.match(/^TITLE:\s*(.*)$/i)){ title = m[1].trim(); mode=''; continue; }
    if(m = line.match(/^SOURCE:\s*(.*)$/i)){ source = m[1].trim(); mode=''; continue; }
    /* Where the recipe came from. Carried in the syntax rather than only in
       the form, so a reprocessed recipe pasted back in brings its own origin
       with it and the link survives the round trip. SOURCE_URL is what the
       converter instructions specify; bare URL is accepted as an alias
       because it is the obvious thing to type by hand. Must be tested before
       nothing else — /^SOURCE:/ cannot match "SOURCE_URL:" anyway, since the
       colon does not follow, but keeping them adjacent makes that visible. */
    if(m = line.match(/^(?:SOURCE_URL|URL):\s*(.*)$/i)){ sourceUrl = m[1].trim(); mode=''; continue; }
    if(m = line.match(/^IMAGE:\s*(.*)$/i)){ imageUrl = m[1].trim(); mode=''; continue; }
    if(m = line.match(/^TIME:\s*(.*)$/i)){ time = m[1].trim(); mode=''; continue; }
    if(m = line.match(/^SERVINGS:\s*(.*)$/i)){ servings = m[1].trim(); mode=''; continue; }
    /* EQUIPMENT: a size-specific tin/tray/dish the original quantities were
       written for (e.g. "20cm springform tin"). Structured deliberately —
       per the 14 Aug scaling decision, auto-detecting this from free text
       in STEPS/MERGE labels is unreliable (misses phrasings without an
       exact keyword, false-positives on unrelated pans mentioned for
       sautéing), so it's a field the person states once, the same way
       SOURCE is never guessed. Optional: leave it out entirely for recipes
       with no size-specific bakeware (most savoury stovetop dishes, say),
       and the scaling banner simply won't have anything to warn about. */
    if(m = line.match(/^EQUIPMENT:\s*(.*)$/i)){ equipment = m[1].trim(); mode=''; continue; }
    if(m = line.match(/^TAGS:\s*(.*)$/i)){ tagsRaw = m[1].trim(); mode=''; continue; }
    if(m = line.match(/^STEPS:\s*$/i)){ mode='steps'; continue; }
    if(m = line.match(/^NOTES:\s*$/i)){ mode='notes-general'; continue; }
    if(m = line.match(/^VARIATIONS:\s*$/i)){ mode='notes-variations'; continue; }
    if(m = line.match(/^STORING:\s*$/i)){ mode='notes-storing'; continue; }
    if(m = line.match(/^FREEZING:\s*$/i)){ mode='notes-freezing'; continue; }
    if(m = line.match(/^TIPS:\s*$/i)){ mode='notes-tips'; continue; }
    if(m = line.match(/^GROUP\s+(\w+)\s*:\s*$/i)){ currentGroup = {handle:m[1], items:[]}; groups.push(currentGroup); mode='group'; continue; }
    if(m = line.match(/^STAGE:\s*$/i)){ currentStage = []; stages.push(currentStage); mode='stage'; continue; }
    if(m = line.match(/^MERGE\s+(.+?)\s*->\s*(\w+)\s*:\s*(.+)$/i)){
      const inputs = m[1].split(',').map(s=>s.trim()).filter(Boolean);
      if(!currentStage){ currentStage=[]; stages.push(currentStage); }
      const {label, duration} = extractStepDuration(m[3].trim());
      currentStage.push({inputs, output:m[2].trim(), label, duration});
      mode='stage';
      continue;
    }
    if(m = line.match(SPLIT_LINE)){
      if(!currentStage){ currentStage=[]; stages.push(currentStage); }
      const outputs = m[2].split(',').map(s=>s.trim());
      const {label, duration} = extractStepDuration(m[3].trim());
      /* `output`, the first part, is the step's own name wherever a step is known by one handle (the timeline, the run's ticks). */
      currentStage.push({inputs:[m[1]], output:outputs[0], outputs, split:true, label, duration});
      mode='stage';
      continue;
    }
    if(mode==='steps') setup.push(line);
    else if(mode==='notes-general') notes.general.push(line);
    else if(mode==='notes-variations') notes.variations.push(line);
    else if(mode==='notes-storing') notes.storing.push(line);
    else if(mode==='notes-freezing') notes.freezing.push(line);
    else if(mode==='notes-tips') notes.tips.push(line);
    else if(mode==='group' && currentGroup) currentGroup.items.push(line);
    const prose = mode === 'steps' || mode.startsWith('notes-');
    if(prose ? KEYWORD_SHAPE.test(line) : KEYWORD_LINE.test(line)) unread.push({ line, why: 'looks like a GROUP, STAGE or MERGE line but is not written as one (a handle is letters, digits and _ only; the arrow is ->)' });
    else if(SPLIT_SHAPE.test(line) && (!prose || line.startsWith('SPLIT'))) unread.push({ line, why: 'looks like a SPLIT line but is not written as one (one name, ->, two or more names with commas between, a colon, then what to do)' });
    else if(mode === '' || mode === 'stage') unread.push({ line, why: mode === 'stage' ? 'inside a STAGE, but not a MERGE line' : 'not under any heading' });
  }
  return {title, source, sourceUrl, imageUrl, time, servings, equipment, tags: parseTags(tagsRaw), setup, notes, groups, stages, unread};
}

/* The header lines and the form are two copies of the same eight facts —
   title, source, source URL, image, time, servings, equipment, tags — so
   they can drift: editing a field doesn't touch the pasted syntax beneath
   it. docs/ARCHITECTURE.md §2 makes the text the source of truth, and
   parseAndPreview refills the form from a parse, so a line left stale is
   not cosmetic: the next PARSE & PREVIEW reads the old value back over the
   field and silently undoes the edit. Until 23 Sep only TITLE: and IMAGE:
   were reconciled (docs/REVIEW-ARCHITECTURE-FINDINGS.md F5); the live
   library had a SOURCE: line, a SERVINGS: line and two TAGS: lines that
   disagreed with their columns, each left by a save through the form.

   One function for all eight, called on every save (add and edit):

   - an existing line is rewritten in place, whatever its position;
   - a missing line is inserted where the converter would have put it,
     after the nearest header that precedes it in HEADER_ORDER;
   - an empty value removes the line, so "no image" or "no equipment" is
     written the way a converter writes it — by leaving the line out —
     rather than as an empty `EQUIPMENT:`. TITLE: is never empty (the save
     handler substitutes 'Untitled recipe') so it is never removed.

   Matching mirrors parseRecipe: case-insensitive, and SOURCE_URL accepts
   the bare URL: spelling the parser also accepts. */
const HEADER_ORDER = ['TITLE', 'SOURCE', 'SOURCE_URL', 'IMAGE', 'TIME', 'SERVINGS', 'EQUIPMENT', 'TAGS'];
const HEADER_MATCH = {
  TITLE: /^TITLE:\s*.*$/im,
  SOURCE: /^SOURCE:\s*.*$/im,
  SOURCE_URL: /^(?:SOURCE_URL|URL):\s*.*$/im,
  IMAGE: /^IMAGE:\s*.*$/im,
  TIME: /^TIME:\s*.*$/im,
  SERVINGS: /^SERVINGS:\s*.*$/im,
  EQUIPMENT: /^EQUIPMENT:\s*.*$/im,
  TAGS: /^TAGS:\s*.*$/im,
};
function withUpdatedHeaderLine(syntaxText, key, value){
  const text = String(syntaxText || '');
  const clean = (value === null || value === undefined) ? '' : String(value).trim();
  const re = HEADER_MATCH[key];
  const line = `${key}: ${clean}`;
  if(re.test(text)){
    /* A function, not a string, as the replacement: a title containing `$&`
       or `$1` would otherwise be read as a back-reference. The `\n?` on
       removal takes the line's own newline with it, so a dropped header
       leaves no blank line behind in the block. */
    return clean
      ? text.replace(re, () => line)
      : text.replace(new RegExp(re.source + '\\n?', 'im'), '');
  }
  if(!clean) return text;
  /* Insert after the closest header that should precede this one. Splicing
     by index rather than replacing the matched string, so a header whose
     text also occurs earlier in the recipe cannot be mistaken for it. */
  const idx = HEADER_ORDER.indexOf(key);
  for(let i = idx - 1; i >= 0; i--){
    const m = text.match(HEADER_MATCH[HEADER_ORDER[i]]);
    if(m){
      const end = m.index + m[0].length;
      return text.slice(0, end) + `\n${line}` + text.slice(end);
    }
  }
  /* Nothing precedes it: put it before the first header that follows, or
     first of all rather than lose it. */
  for(let i = idx + 1; i < HEADER_ORDER.length; i++){
    const m = text.match(HEADER_MATCH[HEADER_ORDER[i]]);
    if(m) return text.slice(0, m.index) + `${line}\n` + text.slice(m.index);
  }
  return `${line}\n${text}`;
}

/* The TAGS: line as the converter writes it and parseTags reads it:
   `course=Main, keyword, keyword`. parseTags folds any other `key=` pair
   into a plain keyword, so a rewritten line carries the same information
   the parse did, spelled the one way the app now writes. */
function tagsToLine(tags){
  const t = tags || {};
  const parts = [];
  if(t.course) parts.push(`course=${t.course}`);
  (t.keywords || []).forEach(k => { if(k) parts.push(k); });
  return parts.join(', ');
}

/* Every header line from the form's fields, in one pass. `fields` is the
   object the save handler builds, so the row and the text are written
   from the same values and cannot disagree. */
function withUpdatedHeaderLines(syntaxText, fields){
  let text = String(syntaxText || '');
  text = withUpdatedHeaderLine(text, 'TITLE', fields.title);
  text = withUpdatedHeaderLine(text, 'SOURCE', fields.source);
  text = withUpdatedHeaderLine(text, 'SOURCE_URL', fields.sourceUrl);
  text = withUpdatedHeaderLine(text, 'IMAGE', fields.imageUrl);
  text = withUpdatedHeaderLine(text, 'TIME', fields.time);
  text = withUpdatedHeaderLine(text, 'SERVINGS', fields.servings);
  text = withUpdatedHeaderLine(text, 'EQUIPMENT', fields.equipment);
  text = withUpdatedHeaderLine(text, 'TAGS', tagsToLine(fields.tags));
  return text;
}

/* Which of those eight lines a save would change, by name. Each key is tried on its own
   against the text through withUpdatedHeaderLine, the function the save uses, so the list
   cannot say something the save does not do (BEFORE YOU SAVE, PR 4 of the add-recipe plan).
   A line that is missing and would be added counts as a change; one that is missing and
   stays missing does not. The keys are independent, so trying them one at a time gives
   the same answer as withUpdatedHeaderLines does in one pass. */
function changedHeaderKeys(syntaxText, fields){
  const text = String(syntaxText || '');
  const f = fields || {};
  const wanted = { TITLE: f.title, SOURCE: f.source, SOURCE_URL: f.sourceUrl, IMAGE: f.imageUrl,
    TIME: f.time, SERVINGS: f.servings, EQUIPMENT: f.equipment, TAGS: tagsToLine(f.tags) };
  return HEADER_ORDER.filter(key => withUpdatedHeaderLine(text, key, wanted[key]) !== text);
}

/* A recipe's TIME text, split into the figure and whether it is marked as an estimate (18 Oct 2026). The converter
   writes `TIME: est. 1 hr 45` when the source gave no overall time and the figure was worked out from the method
   (converter/conversion-instructions.md, "Estimating TIME"). The marker stays inside the text on purpose, in the
   TIME: line and in recipes.time_text: there is no second column to keep in step with the syntax, a copy from
   another household carries it, and editing the TIME box to a real figure removes the estimate in the same keystroke.
   Anything else comes back as it was, trimmed ("35 min", "1 hr 40", whatever a person typed); "est." with no figure
   after it is not an estimate of anything, so it is left alone too. */
function splitTimeText(t){
  const s = String(t == null ? '' : t).trim();
  const m = s.match(/^est\.?\s+(\S.*)$/i);
  return m ? { text: m[1].trim(), estimated: true } : { text: s, estimated: false };
}

/* The two original single-line helpers, kept as names because the image
   sweep's write-back (applyRehostedUrl, runImageSweep) still reconciles
   IMAGE: on its own, and because the general function above grew out of
   them. Behaviourally they are the general function with the key fixed. */
function withUpdatedTitleLine(syntaxText, newTitle){
  return withUpdatedHeaderLine(syntaxText, 'TITLE', newTitle);
}
function withUpdatedImageLine(syntaxText, url){
  return withUpdatedHeaderLine(syntaxText, 'IMAGE', url);
}

/* ------------------------------- Scaling -------------------------------
   Rewrites ingredient quantities and SERVINGS in raw syntax text by a
   multiplier — used by both permanent scaling (Edit screen, saves back to
   the recipe) and ad-hoc scaling (Viewer, session-only, never saved). Same
   function underlies both, since the actual maths is identical; only what
   happens to the result differs.

   Deliberately conservative: only lines inside a GROUP block are touched
   (ingredient lines), identified via splitQty the same way the flow table
   itself parses them — never STEPS, MERGE labels, or NOTES text, since a
   number appearing there might be an oven temperature, a stage duration,
   or plain prose, not a quantity to scale. A line whose quantity isn't in
   a form parseIngredientAmount recognises (a whole item with no number,
   "a pinch", "to taste") is left completely untouched rather than guessed
   at — the same "don't guess" principle used throughout this app.

   EQUIPMENT is never touched here — that's the entire point of the field;
   see the 14 Aug decision on flagging rather than attempting to scale
   bakeware.

   Known limitation: purely arithmetic, no grammar awareness. Scaling
   "2 large eggs" down to ×0.5 produces "1 large eggs," not "1 large egg" —
   fixing singular/plural agreement for arbitrary ingredient names would
   need real language handling, not a regex, so this is left as a minor
   cosmetic rough edge rather than attempted and gotten subtly wrong in a
   different way. The number itself is always correct.

   Related: phrasing like "1/2 a lemon" (with the article "a") scales to
   something like "1 1/2 a lemon" — awkward, but pre-existing to splitQty
   itself, not introduced by scaling. Writing "1/2 lemon" without the
   article avoids it and scales cleanly; not fixed here to avoid touching
   splitQty's parsing, which the shopping list and everything else also
   depends on. */
/* `alias` (optional) is the household's word matches, as aggregateShoppingLines takes them: a name matched to a liquid
   is a liquid here too. */
function scaleRecipeSyntax(syntaxText, multiplier, alias){
  const lines = String(syntaxText||'').split('\n');
  let inGroup = false;
  const scaledLines = lines.map(line=>{
    const trimmed = line.trim();
    if(/^GROUP\s+\w+\s*:\s*$/i.test(trimmed)){ inGroup = true; return line; }
    /* Any header line ends the group — including the keyed ones that carry a
       value (TITLE:, SERVINGS: and friends). They only ever appear above the
       first GROUP today, so this is belt and braces, but after P1 this runs
       on every shopping-list build and a stray "TIME: 1 hr" below a group
       would otherwise be read as an ingredient and scaled. */
    if(trimmed === ''
       || /^(STEPS|STAGE|NOTES|VARIATIONS|STORING|FREEZING|TIPS)\s*:?\s*$/i.test(trimmed)
       || /^(TITLE|SOURCE|SOURCE_URL|URL|IMAGE|TIME|SERVINGS|EQUIPMENT|TAGS)\s*:/i.test(trimmed)
       || /^MERGE\b/i.test(trimmed) || SPLIT_LINE.test(trimmed)){
      inGroup = false;
      return line;
    }
    if(!inGroup) return line;

    const {qty, rest} = splitQty(trimmed);
    if(!qty) return line; // no recognisable leading quantity at all — a bare "salt to taste" style line, left as-is
    const parsed = parseIngredientAmount(qty);
    if(!parsed) return line; // quantity present but not a form we can scale confidently (e.g. "a pinch")
    const scaledTop = (parsed.count !== undefined ? parsed.count : parsed.low !== undefined ? parsed.high : parsed.amount) * multiplier;
    /* "1 pinch nutmeg" has no unit, so its number scaled like any other and a
       permanent scale wrote "1 1/2 pinch nutmeg" (the October review's F45).
       A pinch, a dash or a handful is scaled only when every number it comes to
       is whole, and its word then agrees with the number; otherwise the line is
       left as written, since half a pinch is still a pinch. */
    const imprecise = !parsed.unit && rest.match(/^(pinch|dash|handful|knob|squeeze|splash)(es|s)?\b/i);
    let restOut = rest;
    /* "1 tin chickpeas" doubled was "2 tin chickpeas": a tin, unlike a pinch, halves sensibly, so it scales to any
       number, and only its word agrees with it (18 Oct 2026). */
    const tinWord = !parsed.unit && !imprecise && rest.match(/^tins?\b/i);
    if(tinWord) restOut = (scaledTop > 1 ? 'tins' : 'tin') + rest.slice(tinWord[0].length);
    if(imprecise){
      const nums = parsed.low !== undefined ? [parsed.low, parsed.high] : [parsed.count !== undefined ? parsed.count : parsed.amount];
      if(nums.some(n => Math.abs(n * multiplier - Math.round(n * multiplier)) > 1e-9)) return line;
      const word = imprecise[1].toLowerCase();
      const many = scaledTop > 1 ? (/(ch|sh)$/.test(word) || word === 'dash' ? word + 'es' : word + 's') : word;
      restOut = many + rest.slice(imprecise[0].length);
    }
    /* The unit as it was typed, not normalised: until the October review (F45) a
       permanent scale from EDIT rewrote "1 L water" as "2 l water" and "100 grams"
       as "200 g". A spelled-out unit agrees with its new number ("1 litre" ×2 is
       "2 litres"); an abbreviation is kept exactly. The list normalises either. */
    const typed = (qty.match(/[a-zA-Z]+$/) || [''])[0];
    const LONG_UNIT = /^(cup|teaspoon|tablespoon|gram|gramme|kilo|kilogram|millilitre|milliliter|litre|liter)s?$/i;
    const agreeWith = parsed.count !== undefined ? parsed.each : scaledTop;
    const unitWord = !parsed.unit ? '' : !LONG_UNIT.test(typed) ? typed
      : typed.replace(/s$/i, '') + (agreeWith > 1 ? 's' : '');
    // keep a space between amount and unit only if the original had one ("3 tbsp" vs "500g")
    const unitText = parsed.unit ? `${parsed.space ? ' ' : ''}${unitWord}` : '';
    /* A liquid is rewritten by its amount in ml (18 Oct 2026, see liquidUnit): "3 tbsp olive oil" doubled is
       "90 ml olive oil", and "100 ml stock" quartered "1 1/2 tbsp stock". A line in ml or litres is a liquid, since the
       converter measures only liquids that way; a spoon line only when its name is one. A range takes its unit from
       its upper end. Never at ×1, so a recipe reads as written until it is scaled; never a weight or "3 x 1 litre". */
    const LIQ_ML = { tsp: 5, tbsp: 15, ml: 1, l: 1000 };
    if(multiplier !== 1 && parsed.count === undefined && LIQ_ML[parsed.unit]
       && (parsed.unit === 'ml' || parsed.unit === 'l' || liquidLine(rest, parsed, alias))){
      const per = LIQ_ML[parsed.unit] * multiplier;
      const unit = liquidUnit(scaledTop * LIQ_ML[parsed.unit]);
      const num = ml => liquidNumber(ml, unit);
      const body = parsed.low !== undefined ? `${num(parsed.low * per)}${/to/i.test(parsed.dash) ? ' to ' : parsed.dash}${num(parsed.high * per)}`
        : num(parsed.amount * per);
      /* The same unit keeps its spelling, a spelled-out one agreeing with its number ("1 litre" halved is still
         "1 litre"'s word); a new unit is written as the converter writes it. */
      let word = ' ' + unit;
      if(normalizeUnit(unit) === parsed.unit){
        const n = parseFraction(num(scaledTop * LIQ_ML[parsed.unit]));
        word = !LONG_UNIT.test(typed) ? unitText : `${parsed.space ? ' ' : ''}${typed.replace(/s$/i, '')}${n !== null && n > 1 ? 's' : ''}`;
      }
      return (parsed.upTo ? 'up to ' : '') + body + word + ' ' + restOut;
    }
    /* A solid the converter turned from spoons into grams keeps its spoons in the note ("30 g light brown sugar (2 tbsp)"),
       and they scale with it: see scaleSpoonNote. Only a line in grams, only away from ×1. */
    if(multiplier !== 1 && parsed.count === undefined && (parsed.unit === 'g' || parsed.unit === 'kg')){
      restOut = scaleSpoonNote(restOut, multiplier);
    }
    let rebuiltQty;
    if(parsed.count !== undefined){
      /* "3 x 125 g tins": more people means more tins, not bigger ones. */
      rebuiltQty = `${formatAmount(parsed.count * multiplier)} x ${formatAmount(parsed.each)}${unitText}`;
    } else if(parsed.low !== undefined){
      const dash = /to/i.test(parsed.dash) ? ' to ' : parsed.dash;
      rebuiltQty = `${formatAmount(parsed.low * multiplier)}${dash}${formatAmount(parsed.high * multiplier)}${unitText}`;
    } else {
      rebuiltQty = `${formatAmount(parsed.amount * multiplier)}${unitText}`;
    }
    return (parsed.upTo ? 'up to ' : '') + rebuiltQty + ' ' + restOut;
  });

  let result = scaledLines.join('\n');

  // SERVINGS scales too, rounded to a whole number — you can't cook for 4.5 people
  result = result.replace(/^SERVINGS:\s*(.*)$/im, (full, val)=>{
    const n = parseFloat(val.trim());
    if(isNaN(n)) return full;
    return `SERVINGS: ${Math.max(1, Math.round(n * multiplier))}`;
  });

  return result;
}

/* The spoons a solid was converted from (converter 2026-10-18.5, 18 Oct 2026): "30 g light brown sugar (2 tbsp)". Scaled with the
   grams, or doubling the recipe would read "60 g light brown sugar (2 tbsp)" and the note would be a wrong quantity. Only a bracket
   that opens with a spoon amount is touched, so "(or honey)", "(1 tin)" and "(3 × 125 g tins)" never are; a range, a mixed
   number, "heaped" before the unit and anything after the amount ("(2 tbsp, at room temperature)") all keep their words, and
   the unit is kept as typed. The first such bracket only. A bracket that is not a clean spoon amount is left as it was: a
   stale note is better than a guessed one, and the converter is told to write it this way. */
const SPOON_NOTE_RE = new RegExp('^(\\s*)(' + QTY_NUM + ')(?:(\\s*(?:-|–|—|\\s+to\\s+)\\s*)(' + QTY_NUM + '))?(\\s?)' +
  '((?:heaped|heaping|level|scant|generous|rounded)\\s+)?(tsp|tbsp|teaspoons?|tablespoons?)\\b', 'i');
function scaleSpoonNote(rest, multiplier){
  let done = false;
  return rest.replace(/\(([^()]*)\)/g, (whole, inner) => {
    if(done) return whole;
    const m = inner.match(SPOON_NOTE_RE);
    if(!m) return whole;
    const lo = parseFraction(m[2]), hi = m[4] === undefined ? null : parseFraction(m[4]);
    if(lo === null || (m[4] !== undefined && hi === null)) return whole;
    done = true;
    const top = (hi === null ? lo : hi) * multiplier;
    const unit = /^(teaspoon|tablespoon)s?$/i.test(m[7]) ? m[7].replace(/s$/i, '') + (top > 1 ? 's' : '') : m[7];
    const body = hi === null ? formatAmount(lo * multiplier) : `${formatAmount(lo * multiplier)}${m[3]}${formatAmount(hi * multiplier)}`;
    return `(${m[1]}${body}${m[5]}${m[6] || ''}${unit}${inner.slice(m[0].length)})`;
  });
}

/* ======================= "always use" swaps ======================= */

/* A swap marked ALWAYS USE (19 Dec 2026, asked for by the household for an allergy): every recipe being cooked, and the
   shopping list, shows the replacement in the original's place, for the whole household. The recipe as stored is never
   changed: this rewrites a copy of its text on its way to the screen or the list, and turning the swap off puts everything
   back. The Edit form, COMPARE WITH SOURCE, the export and the backups all read the stored text.

   An ingredient line is swapped when the list would call it by the swap's name: the same match as the ⇄ SWAP marker
   (findSwapMatchesForKey in index.html), so a swap for "butter" never takes "peanut butter". On a swapped line the name, the
   words before the first comma or bracket, becomes the replacement as typed; a count word in front of the name ("1 tin",
   "2 cloves", "a pinch of") stays, and so does everything after the name ("roughly chopped", "(or cashews)"). The amount is
   multiplied by the swap's ratio, through scaleRecipeSyntax, so it reads as a scaled recipe would.

   The steps (each MERGE line's words, and STEPS) say the replacement wherever they name the ingredient as a swapped line
   did, as the swap writes it, or as the list names it, singular or plural, as a whole word. A step's word is left alone
   where it is part of another ingredient of the same recipe that was not swapped ("peanut butter", for a swap of butter), and
   a replacement is never swapped again. NOTES are the author's asides and are left as written.

   It matches names only, so it cannot know that pesto has nuts in it: help.html and Settings say so.

   Because the match is the list's strict one, a swap for "peanuts" does not take "salted peanuts" or "peanut butter": the list
   counts those as other things, and swapping peanut butter for sunflower seeds would be wrong. For an allergy that must not
   pass in silence, so every line left as it was that still names the swap's word, as a whole word, is reported in `check`, and
   the recipe says so beside the swaps it made; a swap for that name too covers it.

   Returns { syntax, applied, check }: `applied` holds one entry per swap that changed anything, { swap, from, lines }, `from`
   being the original names as the recipe wrote them (deduplicated), `lines` how many lines it changed; `check` one entry per
   swap whose word is still on a line, { swap, names }, the names as written. */
function applyAlwaysSwaps(syntaxText, swaps){
  const text = String(syntaxText || '');
  const byKey = new Map();
  (swaps || []).forEach(s=>{
    if(!s || !String(s.original || '').trim() || !String(s.replacement || '').trim()) return;
    const k = shoppingKeyForName(String(s.original).trim());
    if(k && !byKey.has(k)) byKey.set(k, s);
  });
  if(!byKey.size) return { syntax: text, applied: [], check: [] };
  const words = Array.from(byKey.values()).map(s=> ({ swap: s, forms: alwaysSwapForms(String(s.original).trim()) }));
  const checks = new Map();      // swap -> { swap, names: [] }

  const lines = text.split('\n');
  const kept = [];               // the names of lines left as they were, so a step's word inside one is not swapped
  const used = new Map();        // swap -> { swap, from: [], lines }
  let inGroup = false;
  const out = lines.map(line=>{
    const trimmed = line.trim();
    if(/^GROUP\s+\w+\s*:\s*$/i.test(trimmed)){ inGroup = true; return line; }
    if(!inGroup || alwaysSwapGroupEnds(trimmed)){ inGroup = false; return line; }
    const { qty, rest } = splitQty(trimmed);
    const swap = byKey.get(shoppingKeyForName(rest));
    const parts = alwaysSwapNameParts(rest);
    if(!swap){
      if(!parts.name) return line;
      kept.push(parts.name);
      words.forEach(w=>{
        if(!w.forms.some(f=> alwaysSwapHas(parts.name, f))) return;
        const c = checks.get(w.swap) || checks.set(w.swap, { swap: w.swap, names: [] }).get(w.swap);
        if(!c.names.includes(parts.name)) c.names.push(parts.name);
      });
      return line;
    }
    const ratio = Number(swap.ratio);
    const scaled = (qty && ratio > 0 && ratio !== 1) ? scaleRecipeSyntax('GROUP a:\n' + trimmed, ratio).split('\n')[1] : trimmed;
    const s = splitQty(scaled);
    const p = alwaysSwapNameParts(s.rest);
    const tail = !p.tail ? '' : p.tail.charAt(0) === ',' ? p.tail : ' ' + p.tail;
    const entry = used.get(swap) || used.set(swap, { swap, from: [], lines: 0 }).get(swap);
    if(p.name && !entry.from.includes(p.name)) entry.from.push(p.name);
    entry.lines += 1;
    return (s.qty ? s.qty + ' ' : '') + p.lead + String(swap.replacement).trim() + tail;
  });
  if(!used.size) return { syntax: text, applied: [], check: Array.from(checks.values()) };

  /* The step words, longest first so "salted peanuts" is taken before "peanuts". */
  const terms = [];
  used.forEach(({ swap, from })=>{
    const names = from.concat([String(swap.original).trim(), shoppingLine(from[0] || swap.original, null).display]);
    /* A step often names a "salted peanuts" line as "the peanuts", so a name's last word counts too, unless it is a word
       for a mixture ("soy sauce", then "pour over the sauce", is the sauce just made) or another ingredient of this recipe
       ends in it too ("the oil", where the recipe has olive oil and sesame oil). "Peanut butter" beside "salted peanuts" does
       not stop "the peanuts": a step's own "peanut butter" is held aside whole (alwaysSwapWords). */
    from.forEach(n=>{
      const w = n.split(/\s+/);
      const last = w[w.length - 1];
      if(w.length < 2 || ALWAYS_SWAP_MIXTURE.has(foldPlural(last.toLowerCase()))) return;
      if(kept.some(k=> alwaysSwapForms(last).includes(k.split(/\s+/).pop().toLowerCase()))) return;
      names.push(last);
    });
    names.forEach(n=> alwaysSwapForms(n).forEach(f=> terms.push({ f, to: String(swap.replacement).trim() })));
  });
  terms.sort((a, b)=> b.f.length - a.f.length);
  const guard = [...new Set(kept.flatMap(alwaysSwapForms))].sort((a, b)=> b.length - a.length);

  let mode = '';
  const final = out.map(line=>{
    const trimmed = line.trim();
    if(/^STEPS:\s*$/i.test(trimmed)){ mode = 'steps'; return line; }
    const merge = trimmed.match(/^(MERGE\s+.+?->\s*\w+\s*:\s*)(.+)$/i) || (SPLIT_LINE.test(trimmed) && trimmed.match(/^([^:]+:\s*)(.+)$/));
    if(merge){ mode = ''; return merge[1] + alwaysSwapWords(merge[2], terms, guard); }
    if(/^[A-Z_]+\s*:/.test(trimmed) || /^GROUP\s/i.test(trimmed)){ mode = ''; return line; }
    return mode === 'steps' && trimmed ? alwaysSwapWords(line, terms, guard) : line;
  });
  return { syntax: final.join('\n'), applied: Array.from(used.values()), check: Array.from(checks.values()) };
}
/* Words that name a mixture made in the recipe as often as a thing bought, so a step's "the sauce" is never taken for one. */
const ALWAYS_SWAP_MIXTURE = new Set(['sauce', 'paste', 'dressing', 'marinade', 'glaze', 'mix', 'mixture', 'seasoning', 'spice', 'batter', 'dough', 'syrup']);
/* Whether `name` holds `form` as a whole word or words. */
function alwaysSwapHas(name, form){
  return new RegExp('(^|[^\\p{L}\\p{N}])' + form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}\\p{N}])', 'iu').test(name);
}
/* What ends a GROUP's lines, as scaleRecipeSyntax reads it. */
function alwaysSwapGroupEnds(trimmed){
  return trimmed === ''
    || /^(STEPS|STAGE|NOTES|VARIATIONS|STORING|FREEZING|TIPS)\s*:?\s*$/i.test(trimmed)
    || /^(TITLE|SOURCE|SOURCE_URL|URL|IMAGE|TIME|SERVINGS|EQUIPMENT|TAGS)\s*:/i.test(trimmed)
    || /^MERGE\b/i.test(trimmed) || SPLIT_LINE.test(trimmed);
}
/* A line's words after its amount, in three: a count word and its article in front ("a pinch of", "tin", "small bunch"),
   the name (up to the first comma or bracket), and everything after. */
function alwaysSwapNameParts(rest){
  const r = String(rest || '');
  const cut = r.search(/[,(]/);
  const head = (cut === -1 ? r : r.slice(0, cut)).trim();
  const tail = cut === -1 ? '' : r.slice(cut).trim();
  const words = head.split(/\s+/).filter(Boolean);
  let i = /^(a|an|one)$/i.test(words[0] || '') ? 1 : 0;
  while(i < words.length - 1 && DESCRIPTOR_WORDS.has(words[i].toLowerCase())) i++;
  let lead = '';
  if(i < words.length - 1 && COUNT_UNITS[words[i].toLowerCase()]){
    i++;
    if(words[i] && words[i].toLowerCase() === 'of' && i < words.length - 1) i++;
    lead = words.slice(0, i).join(' ') + ' ';
  }
  return { lead, name: lead ? words.slice(i).join(' ') : head, tail };
}
/* A name as a step may write it: as given, and singular or plural. */
function alwaysSwapForms(name){
  const n = String(name || '').trim().toLowerCase();
  if(!n) return [];
  const forms = [n];
  if(/s$/.test(n)) forms.push(n.slice(0, -1)); else forms.push(n + 's');
  if(/ies$/.test(n)) forms.push(n.slice(0, -3) + 'y');
  if(/[^aeiou]y$/.test(n)) forms.push(n.slice(0, -1) + 'ies');
  return forms;
}
/* One step's words with every term swapped as a whole word, keeping a capital at its start. A guarded name (another
   ingredient's) and each replacement put in are held aside first, so neither is swapped. */
function alwaysSwapWords(words, terms, guard){
  const held = [];
  const hold = s=> '\uE000' + (held.push(s) - 1) + '\uE001';
  const whole = f=> new RegExp('(^|[^\\p{L}\\p{N}])(' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?=$|[^\\p{L}\\p{N}])', 'giu');
  let s = String(words);
  guard.forEach(g=>{ if(terms.some(t=> t.f !== g && g.includes(t.f))) s = s.replace(whole(g), (m, pre, w)=> pre + hold(w)); });
  terms.forEach(t=>{
    s = s.replace(whole(t.f), (m, pre, w)=> pre + hold(/^\p{Lu}/u.test(w) ? t.to.charAt(0).toUpperCase() + t.to.slice(1) : t.to));
  });
  return s.replace(/\uE000(\d+)\uE001/g, (m, i)=> held[+i]);
}

function buildRows(groups){
  const rows=[]; const ranges={};
  groups.forEach(g=>{
    const start = rows.length;
    g.items.forEach(item=>{
      const {qty,rest} = splitQty(item);
      rows.push({qty,rest});
    });
    ranges[g.handle] = {rowStart:start, rowSpan:g.items.length};
  });
  return {rows, ranges};
}

/* ------------------------------- Rows for a recipe with a SPLIT (issue #261, 1 Jan 2027) -------------------------------
   A step is one box, so what it joins must sit on neighbouring rows. Without a SPLIT the order of the GROUPs is the author's job.
   With one it cannot be: the yolks belong beside the sugar they are whisked with and the whites beside theirs, and the eggs are
   one line. So the rows are ordered here, and only for a recipe that has a SPLIT. The order as written is kept if it works; else
   the first that does, trying the earliest-written row first at every place.

   How it is found. Each GROUP is a block of rows; a GROUP that is split is one block per part. Each step gives a set of blocks that
   must end up side by side, and a step that takes only some parts of a divided mixture must have its other blocks side by side AND
   beside that whole mixture, since the part is one end of it. Blocks are placed from the top, and while a set is begun and not
   finished only its own blocks may come next. That is a complete search, so "no order" means there is none, which does happen:
   two things each divided between the same two bowls. The caller then says so, and the recipe wants separate lines.

   Returns { rows, ranges, cuts, error }: `rows` as buildRows with each row's `group`, since they may not be in the order written; a
   line that covers several rows carries `span`, and the rows under it `cont`; `ranges` by GROUP handle; `cuts`, for each SPLIT (the op itself is the key), its parts from the top down, `{ h, rows }`. */
const SPLIT_SEARCH_STEPS = 50000;   // far beyond any recipe in the library; a bound so that a bad input cannot hang the page
function planSplitRows(groups, stages){
  const blocks = [];                // { group, rows }, in the order written
  const nodes = [];                 // each: { own: Set of blocks, some: Map(split op -> { whole, of, got }), parts } (`parts`: a divided GROUP's blocks)
  const ops = [];                   // { op, inputs, outputs }, as node numbers, since a later step may reuse a name
  const firstUse = {};
  stages.forEach(st=> st.forEach(op=> op.inputs.forEach(h=>{ if(!firstUse[h]) firstUse[h] = op; })));
  let active = {};                  // handle -> node number
  const addNode = n=> nodes.push(n) - 1;
  const sets = new Map();
  const together = set=>{ if(set.size > 1) sets.set([...set].sort((a, b)=> a - b).join(), set); };
  const evenly = (rows, k, j)=> Math.floor(rows / k) + (j < rows % k ? 1 : 0);
  groups.forEach((g, i)=>{
    const use = firstUse[g.handle], k = use && use.split ? use.outputs.length : 1;
    if(!g.items.length) return;
    const mine = [], rows = Math.max(g.items.length, k);
    for(let j = 0; j < k; j++) mine.push(blocks.push({ group: i, rows: evenly(rows, k, j) }) - 1);
    together(new Set(mine));
    active[g.handle] = addNode({ own: new Set(mine), some: new Map(), parts: k > 1 ? mine : null });
  });

  const groupNodes = nodes.length;
  /* Every block with any of a node's rows in it. */
  const reach = n=>{ const all = new Set(n.own); n.some.forEach(s=> reach(s.whole).forEach(b=> all.add(b))); return all; };
  let broken = false;
  stages.forEach(st=>{
    const next = { ...active }, made = [];
    st.forEach(op=>{
      if(op.inputs.some(h=> active[h] === undefined)){ broken = true; return; }   // computeColumns reports it
      const n = { own: new Set(), some: new Map(), parts: null };
      const take = other=>{
        other.own.forEach(b=> n.own.add(b));
        other.some.forEach((s, key)=>{
          const mine = n.some.get(key) || { whole: s.whole, of: s.of, got: new Set() };
          s.got.forEach(h=> mine.got.add(h));
          n.some.set(key, mine);
        });
      };
      op.inputs.forEach(h=> take(nodes[active[h]]));
      /* All the parts of a mixture back in one step are the whole mixture again. */
      for(let key; (key = [...n.some.keys()].find(x=> n.some.get(x).got.size === n.some.get(x).of)) !== undefined;){
        const { whole } = n.some.get(key);
        n.some.delete(key);
        take(whole);
      }
      together(n.own);
      if(n.own.size) n.some.forEach(s=> together(new Set([...n.own, ...reach(s.whole)])));
      const parts = op.split ? nodes[active[op.inputs[0]]].parts : null;
      const outputs = !op.split ? [addNode(n)] : op.outputs.map((h, j)=> addNode(parts
        ? { own: new Set([parts[j]]), some: new Map(), parts: null }
        : { own: new Set(), some: new Map([[op, { whole: n, of: op.outputs.length, got: new Set([h]) }]]), parts: null }));
      ops.push({ op, inputs: op.inputs.map(h=> active[h]), outputs, parts });
      op.inputs.forEach(h=>{ delete next[h]; });
      (op.split ? op.outputs : [op.output]).forEach((h, j)=> made.push([h, outputs[j]]));
    });
    made.forEach(([h, n])=>{ next[h] = n; });
    active = next;
  });

  /* An order of blocks, walked as the diagram will draw it: false if some step's rows are not side by side. A divided mixture's
     parts may go either way up, so each way is tried (`cuts` empty), or the ways already chosen are used. */
  let steps = 0;
  const walk = (order, rowsOf, cuts, whole)=>{
    const at = [], chosen = new Map(cuts || []);
    let row = 0;
    const from = blocks.map(()=> null);
    order.forEach(b=>{ from[b] = [row, row += rowsOf(b)]; });
    nodes.forEach((n, i)=>{ if(i < groupNodes) at[i] = span([...n.own].map(b=> from[b])); });
    let short = null;
    const go = k=>{
      if(k === ops.length) return true;
      if(++steps > SPLIT_SEARCH_STEPS * 2) return false;
      const o = ops[k], box = span(o.inputs.map(i=> at[i]));
      if(!box) return false;
      if(!o.op.split){ at[o.outputs[0]] = box; return go(k + 1); }
      if(o.parts){
        o.outputs.forEach((n, j)=>{ at[n] = from[o.parts[j]]; });
        chosen.set(o.op, o.op.outputs.map((h, j)=> ({ h, top: from[o.parts[j]][0], rows: rowsOf(o.parts[j]) })).sort((a, b)=> a.top - b.top));
        return go(k + 1);
      }
      const size = box[1] - box[0], count = o.outputs.length;
      if(whole && size < count){ short = order.find(b=> from[b][0] < box[1] && from[b][1] >= box[1]); return false; }
      const tryWay = way=>{
        let top = box[0];
        const parts = way.map((h, j)=> ({ h, top: 0, rows: whole ? evenly(size, count, j) : size / count }));
        parts.forEach(x=>{ x.top = top; at[o.outputs[o.op.outputs.indexOf(x.h)]] = [top, top += x.rows]; });
        chosen.set(o.op, parts);
        return go(k + 1);
      };
      if(cuts) return tryWay(cuts.get(o.op).map(x=> x.h));
      const ways = (done, left)=> steps > SPLIT_SEARCH_STEPS * 2 ? false : !left.length ? tryWay(done) : left.some((h, j)=> ways([...done, h], left.filter((x, i)=> i !== j)));
      return ways([], o.op.outputs);
    };
    return go(0) ? { cuts: chosen } : { short };
  };
  /* Ranges that are side by side, as one; null if there is a gap. Parts of a row are compared loosely, being thirds and the like. */
  function span(list){
    const sorted = list.slice().sort((a, b)=> a[0] - b[0]);
    for(let i = 1; i < sorted.length; i++) if(Math.abs(sorted[i][0] - sorted[i - 1][1]) > 1e-9) return null;
    return [sorted[0][0], sorted[sorted.length - 1][1]];
  }

  const must = [...sets.values()];
  const search = ()=>{
    const order = [], placed = new Set(), dead = new Set();
    let found = null, count = 0;
    /* True when this beginning is ruled out whatever its order, so that it need not be met again. */
    const place = ()=>{
      if(++count > SPLIT_SEARCH_STEPS) return false;
      if(order.length === blocks.length){
        const w = walk(order, b=> blocks[b].rows, null, false);
        if(w.cuts) found = { order: order.slice(), cuts: w.cuts };
        return false;
      }
      const key = [...placed].sort((a, b)=> a - b).join();
      if(dead.has(key)) return true;
      const begun = must.filter(set=>{ let n = 0; set.forEach(b=>{ if(placed.has(b)) n++; }); return n > 0 && n < set.size; });
      let ruledOut = true;
      for(let b = 0; b < blocks.length; b++){
        if(placed.has(b) || !begun.every(set=> set.has(b))) continue;
        placed.add(b); order.push(b);
        if(!place()) ruledOut = false;
        order.pop(); placed.delete(b);
        if(found) return false;
      }
      if(ruledOut) dead.add(key);
      return ruledOut;
    };
    place();
    return found;
  };
  const plan = broken ? null : search();
  const order = plan ? plan.order : blocks.map((x, b)=> b);

  /* A mixture of one row divided in two needs a second row to be divided across, as one egg line does. */
  const extra = blocks.map(()=> 0), rowsOf = b=> blocks[b].rows + extra[b];
  let cuts = null;
  for(let tries = 0; plan && !cuts && tries < 200; tries++){
    const w = walk(order, rowsOf, plan.cuts, true);
    if(w.cuts) cuts = w.cuts; else if(w.short === null) break; else extra[w.short]++;
  }

  const rows = [], ranges = {};
  for(let i = 0; i < order.length;){
    const g = groups[blocks[order[i]].group], start = rows.length;
    let total = 0;
    for(const at = i; i < order.length && blocks[order[i]].group === blocks[order[at]].group; i++) total += rowsOf(order[i]);
    g.items.forEach(item=>{ const { qty, rest } = splitQty(item); rows.push({ qty, rest, group: g.handle }); });
    const more = total - g.items.length;
    if(more > 0){
      rows[rows.length - 1].span = more + 1;
      for(let j = 0; j < more; j++) rows.push({ qty: '', rest: '', group: g.handle, cont: true });
    }
    ranges[g.handle] = { rowStart: start, rowSpan: total };
  }
  const names = ops.filter(o=> o.op.split).map(o=> `"${o.op.inputs[0]}"`);
  return { rows, ranges, cuts: cuts || new Map(),
           error: cuts || broken ? '' : `SPLIT ${names.join(' and ')}: no order of rows puts every part beside the step that uses it. Write ${names.length > 1 ? 'one of them' : 'it'} as separate ingredient lines instead.` };
}
/* The parts a SPLIT makes that no later step uses. Advice, not an error: nothing is drawn wrongly, but a part left over is usually a
   step forgotten. */
function unusedSplitParts(stages){
  const left = [];
  (stages || []).forEach((st, i)=> st.forEach(op=>{
    if(op.split) op.outputs.forEach(h=>{ if(!stages.slice(i + 1).some(later=> later.some(o=> o.inputs.includes(h)))) left.push(h); });
  }));
  return left;
}

function computeColumns(groups, stages){
  const plan = stages.some(st=> st.some(op=> op.split)) ? planSplitRows(groups, stages) : null;
  const {rows, ranges} = plan || buildRows(groups);
  const errors = [];
  if(plan && plan.error) errors.push(plan.error);
  /* Two GROUP blocks with one handle, or a MERGE whose output names a group or
     step still in play, used to be laid out silently: the later one overwrote
     the earlier in `ranges` or `active`, and rows were drawn that fed nothing
     (the October review's F41). Reported, not repaired: which one was meant is
     the household's call. */
  const seenHandles = new Set();
  groups.forEach(g=>{
    if(seenHandles.has(g.handle)) errors.push(`GROUP "${g.handle}" is written more than once; give each group its own name.`);
    seenHandles.add(g.handle);
  });
  let active = {};
  groups.forEach(g=>{
    if(!ranges[g.handle]) return;
    active[g.handle] = { rowStart: ranges[g.handle].rowStart, rowSpan: ranges[g.handle].rowSpan, label:'' };
  });

  const columns = [];
  /* Which handles still name a GROUP of raw ingredients rather than the output of a step. A box that brings together two or
     more step outputs is marked `merge`: the Modernist style draws those differently from a step that adds raw ingredients
     to one thing being cooked (docs/PLAN-MODERNIST.md, 15 Oct 2026). Layout does not read it.
     A preparation step's output (withPrepSteps: "slice the leeks") is still raw ingredients, only cut, so it stays in the
     set: otherwise PREPARATION drawn as steps turned "Fry the veg" into a merge it is not as written (18 Oct 2026). The set
     changes only between stages, as `active` does, so the order of lines within a stage cannot change the mark. */
  const rawHandles = new Set(groups.map(g=> g.handle));

  stages.forEach((stageOps, stageIdx)=>{
    const consumed = new Set();
    const newBoxes = [];
    const stageOutputs = [];
    stageOps.forEach(op=>{
      const missing = op.inputs.filter(h=>!active[h]);
      if(missing.length){ errors.push(`Stage ${stageIdx+1}: unknown or already-used handle "${missing.join(', ')}".`); return; }
      const boxes = op.inputs.map(h=>({handle:h, ...active[h]})).sort((a,b)=>a.rowStart-b.rowStart);
      for(let i=1;i<boxes.length;i++){
        if(!(plan && plan.error) && boxes[i].rowStart !== boxes[i-1].rowStart + boxes[i-1].rowSpan){   // one message, not one for every step it upsets
          errors.push(`Stage ${stageIdx+1}: "${op.inputs.join(', ')}" aren't adjacent rows, so they can't merge into one box.`);
        }
      }
      const rowStart = boxes[0].rowStart;
      const rowSpan = boxes.reduce((n,b)=>n+b.rowSpan,0);
      op.inputs.forEach(h=>consumed.add(h));
      /* A SPLIT draws one box for each part, one under the other. They are one step: `splitOf` is its name, the same on each. */
      if(op.split){
        let top = rowStart;
        (plan.cuts.get(op) || op.outputs.map(h=> ({ h, rows:rowSpan }))).forEach(({h, rows})=>{   // no plan: an error is shown, and each part is the whole
          newBoxes.push({ outputHandle:h, rowStart:top, rowSpan:rows, label:op.label, duration:op.duration||null, passthrough:false, part:h.replace(/_/g, ' '), splitOf:op.output });
          if(plan.cuts.has(op)) top += rows;
        });
        stageOutputs.push(op);
        return;
      }
      const stepInputs = op.inputs.filter(h=> !rawHandles.has(h)).length;
      newBoxes.push({ outputHandle:op.output, rowStart, rowSpan, label:op.label, duration:op.duration||null, passthrough:false,
        ...(op.prep ? { prep:true } : {}), ...(stepInputs > 1 ? { merge:true } : {}) });
      stageOutputs.push(op);
    });
    /* The parts of a raw ingredient are raw too; the parts of a mixture are a step's output, as the mixture was. */
    const raws = stageOutputs.map(op=> op.prep || (op.split && rawHandles.has(op.inputs[0])));
    stageOutputs.forEach((op, i)=> (op.outputs || [op.output]).forEach(h=>{ if(raws[i]) rawHandles.add(h); else rawHandles.delete(h); }));

    const carried = [];
    Object.keys(active).forEach(h=>{
      if(!consumed.has(h)) carried.push({ outputHandle:h, ...active[h], passthrough:true });
    });
    const outputs = new Set();
    newBoxes.forEach(b=>{
      if(outputs.has(b.outputHandle) || carried.some(c=>c.outputHandle === b.outputHandle))
        errors.push(`Stage ${stageIdx+1}: "${b.outputHandle}" is already the name of a group or step still in use; give the MERGE a new name.`);
      outputs.add(b.outputHandle);
    });

    const nextActive = {};
    [...newBoxes, ...carried].forEach(b=>{
      nextActive[b.outputHandle] = { rowStart:b.rowStart, rowSpan:b.rowSpan, label:b.label, duration:b.duration, ...(b.part ? { part:b.part, splitOf:b.splitOf } : {}) };
    });
    active = nextActive;

    columns.push([...newBoxes, ...carried].sort((a,b)=>a.rowStart-b.rowStart));
  });

  return {rows, columns, errors};
}

/* ------------------------------- Preparation as steps (#88, 13 Oct 2026) -------------------------------
   docs/PLAN-PREP-STEPS.md, answered "defaults". A line's preparation ("leeks, thinly sliced") is read as done before
   the stage that uses it: mise en place. A device can instead have it drawn as a step of its own, Thinly slice the
   leeks, beside the step before the one that needs it. Worked out here, at display time, from the text as written:
   the converter already puts preparation after the first comma, so no recipe and no converter instruction changes,
   and the shopping list, which reads parseRecipe's groups directly, never sees it.
   Under-detects on purpose, as extractStepDuration does: a word not in the table gives no step. "Ahead of time" states
   (softened, defrosted, soaked, cooked…) genuinely happen before you start, so they are kept out of the table and stay as
   they are; add one only if it is something done at the moment it is needed. Preparation written
   before the name ("150 g grated cheddar") is not read: it may be what you buy. No time is ever invented. */
const PREP_ACTIONS = { sliced:'slice', diced:'dice', chopped:'chop', minced:'mince', grated:'grate', crushed:'crush',
  peeled:'peel', deseeded:'deseed', halved:'halve', quartered:'quarter', cubed:'cube', shredded:'shred', trimmed:'trim',
  torn:'tear', cored:'core', stoned:'stone', crumbled:'crumble', bashed:'bash', zested:'zest', juiced:'juice',
  beaten:'beat', whisked:'whisk', sifted:'sift', drained:'drain', rinsed:'rinse', melted:'melt', toasted:'toast' };
const PREP_ADVERBS = /^(finely|roughly|thinly|thickly|coarsely|lightly)\s+/;
function prepStepFor(line){
  const { rest } = splitQty(String(line || '').trim());
  const plain = rest.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const comma = plain.indexOf(',');
  if(comma < 0) return null;
  let name = plain.slice(0, comma).trim().toLowerCase();
  const clause = plain.slice(comma + 1).split(',')[0].trim().toLowerCase();
  if(!name || !clause || TAIL_NOTES.test(clause) || /^divided\b/.test(clause)) return null;
  const firstWord = name.split(' ')[0];
  if(COUNT_UNITS[firstWord] && name.includes(' ')) name = name.slice(firstWord.length + 1);
  const only = clause.match(/^(zest|juice|leaves) only$/);
  if(only){
    const key = only[1] + ' only';
    return { key, label: only[1] === 'leaves' ? `Pick the ${name} leaves` : `${only[1][0].toUpperCase() + only[1].slice(1)} the ${name}`,
      build: names=> only[1] === 'leaves' ? `Pick the ${prepJoinNames(names)} leaves` : `${only[1][0].toUpperCase() + only[1].slice(1)} the ${prepJoinNames(names)}` };
  }
  const cut = clause.match(/^(?:(finely|roughly|thinly|thickly)\s+)?cut into (.+)$/);
  if(cut){
    const adverb = cut[1] ? cut[1] + ' ' : '';
    const build = names=> prepCap(`${adverb}cut the ${prepJoinNames(names)} into ${cut[2]}`);
    return { key: clause, label: build([name]), build };
  }
  /* Each verb may carry its own adverb: "peeled and finely chopped" is Peel and finely chop (the commonest shape the
     13 Oct measurement found unread). */
  const parts = clause.split(/\s+and\s+/).map(p=>{
    const adv = p.trim().match(PREP_ADVERBS);
    const verb = PREP_ACTIONS[adv ? p.trim().slice(adv[0].length) : p.trim()];
    return verb ? (adv ? adv[1] + ' ' : '') + verb : null;
  });
  if(parts.length > 3 || !parts.every(Boolean)) return null;
  const verbs = parts.join(' and ');
  const build = names=> prepCap(`${verbs} the ${prepJoinNames(names)}`);
  return { key: verbs, label: build([name]), build };
}
function prepCap(s){ return s.charAt(0).toUpperCase() + s.slice(1); }
function prepJoinNames(names){
  return names.length < 2 ? (names[0] || '') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}
/* The recipe as drawn with its preparation as steps. Rows never move: a group with prepared lines is split, in order,
   into parts (runs of unprepared lines, and runs of adjacent lines with the same step), each a one-input MERGE where
   it is prepared. The step that first uses the group takes the parts in its place; they are contiguous rows, so the
   adjacency rule holds by construction. The input is never changed, and a recipe with layout errors comes back as it
   is, so the errors are shown as today. */
function withPrepSteps(parsed){
  if(!parsed || !parsed.groups || !parsed.stages) return parsed;
  if(computeColumns(parsed.groups, parsed.stages).errors.length) return parsed;
  const stages = parsed.stages.map(st=> st.map(op=> ({ ...op, inputs: op.inputs.slice() })));
  const firstUse = h=> stages.findIndex(st=> st.some(op=> op.inputs.includes(h)));
  const instantStage = st=> st.length > 0 && st.every(op=> op.duration && op.duration.instant);
  const alongside = {}, ownColumn = {};
  const groups = [];
  let any = false;
  parsed.groups.forEach(g=>{
    const k = firstUse(g.handle);
    /* What feeds a SPLIT is left as written: dividing it is the preparation, and its parts need it whole. */
    const divided = k >= 0 && stages[k].some(op=> op.split && op.inputs.includes(g.handle));
    const steps = k < 0 || divided ? [] : g.items.map(prepStepFor);
    if(!steps.some(Boolean)){ groups.push({ ...g }); return; }
    any = true;
    const runs = [];
    g.items.forEach((item, j)=>{
      const st = steps[j], key = st ? st.key : null, last = runs[runs.length - 1];
      if(last && last.key === key) last.items.push(item);
      else runs.push({ key, step: st, items: [item] });
    });
    const handles = [];
    runs.forEach((run, n)=>{
      const handle = `${g.handle}~${n + 1}`;
      groups.push({ handle, items: run.items });
      if(!run.key){ handles.push(handle); return; }
      const names = run.items.map(it=> prepNameOf(it));
      const op = { inputs: [handle], output: `${handle}~p`, label: run.step.build(names), duration: null, prep: true };
      const target = k > 0 && !instantStage(stages[k - 1]) ? alongside : ownColumn;
      const at = target === alongside ? k - 1 : k;
      (target[at] = target[at] || []).push(op);
      handles.push(op.output);
    });
    stages[k].forEach(op=>{
      const at = op.inputs.indexOf(g.handle);
      if(at >= 0) op.inputs.splice(at, 1, ...handles);
    });
  });
  if(!any) return parsed;
  const out = [];
  stages.forEach((st, idx)=>{
    if(ownColumn[idx]) out.push(ownColumn[idx]);
    out.push(alongside[idx] ? st.concat(alongside[idx]) : st);
  });
  return { ...parsed, groups, stages: out };
}
function prepNameOf(line){
  const { rest } = splitQty(String(line || '').trim());
  let name = rest.replace(/\([^)]*\)/g, ' ').split(',')[0].replace(/\s+/g, ' ').trim().toLowerCase();
  const firstWord = name.split(' ')[0];
  if(COUNT_UNITS[firstWord] && name.includes(' ')) name = name.slice(firstWord.length + 1);
  return name;
}

/* ------------------------------- Timeline (persistent strip) -------------------------------
   Derives each step's absolute start/end time from the SAME dependency
   graph computeColumns already walks — STAGE order plus which handles
   feed into which MERGE — rather than needing separate timing data. The
   flow syntax already encodes "what happens after what"; this just adds
   "how long," using each step's optional duration (from the 14 Aug
   timing POC) on top of that existing structure.

   Algorithm: walk stages in order (they're already causally ordered — a
   later stage can only consume handles a prior stage produced). A step's
   start time is the latest finish time among everything it consumes; a
   step with no inputs still waiting on anything starts at 0. A step's
   duration is its own recorded timing if present; if absent, a small
   default is used so it still occupies a visible sliver on the timeline
   rather than a zero-width block — deliberately NOT zero, since "no
   timing recorded" and "instantaneous" are different facts and a
   zero-width block would visually claim the latter.

   Returns null if there's no timing data at all anywhere in the recipe —
   the caller uses this to decide whether the timeline strip is worth
   showing (see the "auto-hide when nothing to show" direction from the
   14 Aug mockup discussion). */
const DEFAULT_STEP_MINUTES = 2; // sliver width for steps with no recorded duration, not a claim they take exactly 2 min
function computeTimeline(groups, stages){
  const {ranges} = buildRows(groups);
  let active = {}; // handle -> finishTime
  groups.forEach(g=>{ if(ranges[g.handle]) active[g.handle] = 0; }); // raw ingredients are "ready" at t=0

  const steps = [];
  let anyRealDuration = false;

  stages.forEach(stageOps=>{
    const nextActive = {...active};
    stageOps.forEach(op=>{
      const missing = op.inputs.filter(h=>!(h in active));
      if(missing.length) return; // same malformed-syntax case computeColumns already reports as an error elsewhere
      const startTime = Math.max(0, ...op.inputs.map(h=>active[h]));
      const d = op.duration;
      let durationMin;
      if(d && !d.openEnded){ durationMin = (d.min + d.max) / 2; anyRealDuration = true; }
      else if(d && d.openEnded){ durationMin = DEFAULT_STEP_MINUTES; anyRealDuration = true; } // open-ended still proves timing was considered, just not a fixed figure
      else { durationMin = DEFAULT_STEP_MINUTES; }
      const endTime = startTime + durationMin;
      /* `inputs` (the handles it waits for) and `handsOff` are for the run sheet (docs/PLAN-RUN-SHEET.md); nothing reads them yet. */
      steps.push({ label: op.label, duration: d||null, start: startTime, end: endTime, output: op.output, inputs: op.inputs.slice(), handsOff: !!(d && d.handsOff), ...(op.split ? { outputs: op.outputs.slice() } : {}) });
      (op.outputs || [op.output]).forEach(h=>{ nextActive[h] = endTime; });
    });
    active = nextActive;
  });

  if(!anyRealDuration) return null; // nothing to show a timeline for — every step is the same unknown-length sliver
  const totalSpan = steps.length ? Math.max(...steps.map(s=>s.end)) : 0;
  return { steps, totalSpan };
}

/* FINISH TOGETHER (#87, 13 Oct 2026, docs/PLAN-SIDES.md §4.4). Every dish in a group starts at 0, so a 15-minute rice next
   to a 60-minute curry was shown done 45 minutes early. In 'finish' mode each dish is shifted so all of them end together:
   offset = longest span − its own, steps moved by it. 'start' is the old behaviour. A dish with no timing stays null (no
   lane). `about` says the longest dish has an untimed or open-ended step, whose 2-minute stand-in makes every offset a guess. */
function lineUpTimelines(timelines, mode){
  const timed = (timelines || []).filter(Boolean);
  const totalSpan = timed.length ? Math.max(...timed.map(t=> t.totalSpan)) : 0;
  const longest = timed.find(t=> t.totalSpan === totalSpan);
  const about = !!longest && longest.steps.some(s=> !s.duration || s.duration.openEnded);
  const lanes = (timelines || []).map(t=>{
    if(!t) return null;
    const offset = mode === 'finish' ? totalSpan - t.totalSpan : 0;
    return { offset, totalSpan: t.totalSpan, steps: t.steps.map(s=> ({ ...s, start: s.start + offset, end: s.end + offset })) };
  });
  return { lanes, totalSpan, about };
}

/* ======================= the run sheet, planning half (docs/PLAN-RUN-SHEET.md §4, 23 Oct 2026) =======================
   A plan is a timeline put on a clock. Times here are minutes on one axis the caller chooses (the page uses minutes since local
   midnight), so nothing in this section reads the clock or the page; the page passes "now" and "eat at" in. */

/* A date written for the UK, the house's way: "22 Sep", "22 Sep 2026" with { year: true }, "Tue 22 Sep" with { weekday: true },
   "Tuesday 22 September" with { long: true }; { only: 'weekday' } is "Tue" (or "Tuesday"), and { only: 'month' } "September 2026".
   Written out here, not by toLocaleDateString: a browser in English (UK) writes "Sept", and one in another language its own
   words, and the household reads the same date on every device (docs/PLAN-MODERNIST-ONLY.md, Stage 7). Takes a Date or an
   ISO day ("2026-09-22", read as that day wherever the device is); anything else comes back as it was given. */
const UK_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const UK_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const UK_MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const UK_WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function ukDate(d, opts){
  const o = opts || {};
  let day;
  if(d instanceof Date) day = d;
  else if(typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)){
    const [y, m, dd] = d.slice(0, 10).split('-').map(Number);
    day = new Date(y, m - 1, dd);
    if(day.getMonth() !== m - 1 || day.getDate() !== dd) return d;   /* "2026-13-45" is no day, not 14 Feb */
  }
  else return d;
  if(isNaN(day.getTime())) return d;
  const wd = (o.long ? UK_WEEKDAYS_LONG : UK_WEEKDAYS)[day.getDay()], mo = (o.long ? UK_MONTHS_LONG : UK_MONTHS)[day.getMonth()];
  if(o.only === 'weekday') return wd;
  if(o.only === 'month') return UK_MONTHS_LONG[day.getMonth()] + ' ' + day.getFullYear();
  return (o.weekday || o.long ? wd + ' ' : '') + day.getDate() + ' ' + mo + (o.year ? ' ' + day.getFullYear() : '');
}

/* "17:50" for a time on that axis, rounded to the minute, wrapping at midnight. */
function formatClock(min){
  let m = Math.round(min) % 1440;
  if(m < 0) m += 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/* EAT AT with nobody having chosen one (decided 23 Oct): now plus the longest dish, up to the next five minutes, so the cook can start
   now and eat when it is ready. A time already on the five-minute line is kept. */
function defaultServeAt(nowMin, longestMin, step){
  const q = step || 5;
  return Math.ceil((nowMin + longestMin) / q - 1e-9) * q;
}

/* Every dish's timeline on the clock, ready to eat at `serveAt` (opts.mode 'finish', the default: each dish ends at serveAt, as FINISH
   TOGETHER) or all started together (opts.mode 'start': they begin at serveAt less the longest, as START TOGETHER). The arithmetic is
   lineUpTimelines's; this puts it on the clock and returns the steps flat, each with its dish and place in it. Each dish keeps today's
   shape: dishes are shifted whole, so the strip matches the diagram (decided 23 Oct).

   opts.avoidClash moves hands-on steps that overlap, until none do (AVOID THE CLASH): of two that overlap, the later is moved earlier so
   it ends where the other starts, and whatever feeds it is moved earlier too, if it would not be done by then. Nothing moves later, so
   the steps only ever fall further from the meal, the dish that was moved is ready early, and the meal's start can come earlier. `cleared`
   is false if it gave up (it cannot, with finite steps, but a bound keeps a bad input from hanging the page). */
function planToServe(timelines, serveAt, opts){
  opts = opts || {};
  const mode = opts.mode === 'start' ? 'start' : 'finish';
  const lined = lineUpTimelines(timelines, mode);
  const base = serveAt - lined.totalSpan;
  const steps = [];
  lined.lanes.forEach((lane, dish)=>{
    if(!lane) return;
    /* Whether the cook's hands can be told from this dish at all: only once some step of it is marked hands off. A recipe with no mark
       says nothing about what needs the cook (every step would read as hands on, "bake 25 min" included), so it is left out of the hands
       row and of AVOID THE CLASH until it is marked (decided 23 Oct, on the household's first try). */
    const handsKnown = lane.steps.some(st=> st.handsOff);
    lane.steps.forEach((st, index)=> steps.push({ ...st, dish, index, start: base + st.start, end: base + st.end, moved: 0, handsKnown }));
  });
  const cleared = opts.avoidClash ? avoidClash(steps) : true;
  const lanes = lined.lanes.map((lane, dish)=>{
    if(!lane) return null;
    const mine = steps.filter(st=> st.dish === dish);
    const startAt = Math.min(...mine.map(st=> st.start)), endAt = Math.max(...mine.map(st=> st.end));
    return { dish, steps: mine, startAt, endAt, early: serveAt - endAt };
  });
  const startAt = steps.length ? Math.min(...steps.map(st=> st.start)) : serveAt;
  const readyAt = steps.length ? Math.max(...steps.map(st=> st.end)) : serveAt;
  const unmarked = lined.lanes.map((lane, dish)=> lane && !steps.some(st=> st.dish === dish && st.handsKnown) ? dish : -1).filter(d=> d >= 0);
  return { serveAt, mode, base, totalSpan: lined.totalSpan, about: lined.about, startAt, readyAt, lanes, steps,
           moved: steps.filter(st=> st.moved > 0).length, cleared, unmarked };
}
/* How many minutes earlier the meal has to begin for AVOID THE CLASH (issue #209, 25 Oct 2026). Moving a step earlier can pull the
   first start earlier too, and the cook who opens a recipe and means to start now would then find the start already gone. EAT AT left
   at its default is therefore set later by this much, so the start stays at now. Plans are the same shape wherever EAT AT is put (every
   time moves together), so it is worked out at 0 and does not depend on the clock. Never negative: nothing moves later. */
function clashStartShift(timelines, mode){
  const plain = planToServe(timelines, 0, { mode });
  const clear = planToServe(timelines, 0, { mode, avoidClash: true });
  return Math.max(0, plain.startAt - clear.startAt);
}
/* A step that needs the cook: hands on, with some length (an [instant] step is a moment, not a stretch of time), and in a dish whose
   hands can be told (planToServe's handsKnown: a step with no such flag, as in a hand-made list, is taken as known). */
function needsHands(st){ return st.handsKnown !== false && !st.handsOff && st.end - st.start > 1e-9; }
/* Whether a step is the one that makes `h`: a SPLIT is one step that makes each of its parts. */
function makesHandle(st, h){ return st.outputs ? st.outputs.includes(h) : st.output === h; }
function avoidClash(steps){
  const EPS = 1e-9;
  const feeders = st=> (st.inputs || []).map(h=> steps.find(p=> p.dish === st.dish && makesHandle(p, h))).filter(Boolean);
  const earlier = (st, by)=>{
    st.start -= by; st.end -= by; st.moved += by;
    feeders(st).forEach(f=>{ const late = f.end - st.start; if(late > EPS) earlier(f, late); });
  };
  for(let round = 0; round < 1000; round++){
    const hands = steps.filter(needsHands).sort((a, b)=> a.start - b.start || a.end - b.end || a.dish - b.dish || a.index - b.index);
    let pair = null;
    for(let i = 0; i < hands.length && !pair; i++)
      for(let j = i + 1; j < hands.length; j++){
        if(hands[j].start >= hands[i].end - EPS) break;   // sorted by start: nothing later reaches back to this one
        pair = [hands[i], hands[j]]; break;
      }
    if(!pair) return true;
    earlier(pair[1], pair[1].end - pair[0].start);
  }
  return false;
}

/* When the cook's hands are busy, where they are wanted twice at once, and where they are free: from a plan's flat steps. `busy` is where
   at least one hands-on step is running, `clash` where two or more are, `free` the gaps between busy stretches that are `minFree` minutes
   or more (six by default, decided 23 Oct): a long wait inside the cook, not the minutes before the first step or after the last. All
   three are [from, to] pairs on the plan's clock. */
function handsWindows(steps, opts){
  const minFree = opts && opts.minFree !== undefined ? opts.minFree : 6;
  const hands = (steps || []).filter(needsHands);
  const marks = [...new Set(hands.flatMap(st=> [st.start, st.end]))].sort((a, b)=> a - b);
  const busy = [], clash = [];
  const grow = (list, a, b)=>{ const last = list[list.length - 1]; if(last && Math.abs(last[1] - a) < 1e-9) last[1] = b; else list.push([a, b]); };
  for(let i = 0; i + 1 < marks.length; i++){
    const a = marks[i], b = marks[i + 1];
    const n = hands.filter(st=> st.start <= a + 1e-9 && st.end >= b - 1e-9).length;
    if(n >= 1) grow(busy, a, b);
    if(n >= 2) grow(clash, a, b);
  }
  const free = [];
  for(let i = 0; i + 1 < busy.length; i++){
    const a = busy[i][1], b = busy[i + 1][0];
    if(b - a >= minFree - 1e-9) free.push([a, b]);
  }
  const total = list=> list.reduce((n, w)=> n + (w[1] - w[0]), 0);
  return { busy, clash, free, busyMinutes: total(busy), clashMinutes: total(clash) };
}

/* ======================= the run sheet, running half (docs/PLAN-RUN-SHEET.md §4, 24 Oct 2026) =======================
   Once the cook has started, the plan is re-drawn from what has happened. `marks` says which steps are done and when: { [dish]: { [output
   handle]: { at, direct } } }, `at` a time on the plan's clock, `direct` true for the box the cook tapped and false for one ticked along with a
   later one (ticking a step also ticks what fed into it). `now` is on the same clock. Nothing here reads the clock or stores anything.

   How a done step is drawn (decided 23 Oct, the second mock): a step ticked late runs from its planned start to the tick, so it shows as long
   as it took; one ticked before its planned start was done early and is its own length counted back from the tick; one ticked along with a
   later one keeps its planned times, cut short at the tick if the plan had it ending later. Every step not yet done is re-planned: no earlier
   than planned, no earlier than now, after what feeds it, and a hands-on step never on top of another hands-on step. A step whose planned start
   has passed and whose feeders are all done is running: it keeps its start and ends at the later of its planned end and now. The plan ahead
   runs from when each step ended; nothing done is ever moved.

   `starts` (optional) is the same shape as `marks` but holds when the cook pressed START on a step: { [dish]: { [output handle]: at } }. A step
   with a start is running from it, even before its planned start or before what feeds it (the cook's word), and if it is then ticked it is drawn from
   the start to the tick, as long as it really took. A step with no length has nothing to start. Returns the plan's own shape (steps, lanes, startAt, readyAt), so the rows
   and bars that read a plan read this, plus what each step was planned as and where the meal now stands (`lateBy` minutes after EAT AT). */
function projectRun(plan, marks, now, starts){
  const EPS = 1e-9;
  const src = plan.steps;
  const steps = src.map(st=> ({ ...st, plannedStart: st.start, plannedEnd: st.end, state: 'waiting' }));
  const markOf = st=> marks && marks[st.dish] && marks[st.dish][st.output];
  const startOf = st=> { const a = starts && starts[st.dish] && starts[st.dish][st.output]; return a === undefined || st.end - st.start <= EPS ? undefined : a; };
  const feedersOf = st=> (st.inputs || []).map(h=> steps.find(p=> p.dish === st.dish && makesHandle(p, h))).filter(Boolean);
  const order = steps.slice().sort((a, b)=> a.plannedStart - b.plannedStart || a.dish - b.dish || a.index - b.index);
  const placed = [];                       // hands-on steps with a place, not yet done: [start, end]
  const fixed = new Set();
  /* Pass 1: what has happened (done), and what must be happening now (running). Neither is ever moved. */
  order.forEach(st=>{
    const len = st.plannedEnd - st.plannedStart, m = markOf(st), began = startOf(st);
    if(began !== undefined){ st.started = true; st.startedAt = began; }
    if(m){
      st.state = 'done'; st.doneAt = m.at;
      if(began !== undefined){
        /* Started by the cook: as long as it took from then (a step ticked along with a later one ends at its planned end or its length, whichever is later, and no later than the tick). */
        st.start = Math.min(began, m.at);
        st.end = m.direct ? m.at : Math.min(m.at, Math.max(st.plannedEnd, st.start + len));
      } else if(m.direct){
        if(m.at <= st.plannedStart + EPS){ st.start = m.at - len; st.end = m.at; }
        else { st.start = st.plannedStart; st.end = m.at; }
      } else { st.start = Math.min(st.plannedStart, m.at); st.end = Math.min(st.plannedEnd, m.at); }
      fixed.add(st);
    }
  });
  order.forEach(st=>{
    if(fixed.has(st)) return;
    const len = st.plannedEnd - st.plannedStart;
    const feeders = feedersOf(st);
    if(st.started){
      st.state = 'running';
      st.start = st.startedAt;
      st.end = Math.max(st.start + len, now);
      fixed.add(st);
      if(needsHands(st)) placed.push([st.start, st.end]);
    } else if(len > EPS && st.plannedStart <= now + EPS && feeders.every(f=> f.state === 'done')){
      st.state = 'running';
      st.start = Math.max(st.plannedStart, ...feeders.map(f=> f.end));
      st.end = Math.max(st.start + len, now);
      fixed.add(st);
      if(needsHands(st)) placed.push([st.start, st.end]);
    }
  });
  /* Pass 2: everything else, after what feeds it. */
  const settle = st=>{
    if(fixed.has(st)) return;
    fixed.add(st);   // before the feeders, so a malformed loop cannot recurse for ever
    const len = st.plannedEnd - st.plannedStart;
    const feeders = feedersOf(st);
    feeders.forEach(settle);
    let start = Math.max(st.plannedStart, now, ...feeders.map(f=> f.end));
    if(len > EPS && needsHands(st)){
      for(let guard = 0; guard < 1000; guard++){
        const hit = placed.filter(([a, b])=> a < start + len - EPS && b > start + EPS);
        if(!hit.length) break;
        start = Math.max(...hit.map(([, b])=> b));
      }
      placed.push([start, start + len]);
    }
    st.start = start; st.end = start + len;
  };
  order.forEach(settle);
  const lanes = (plan.lanes || []).map(lane=>{
    if(!lane) return null;
    const mine = steps.filter(st=> st.dish === lane.dish);
    const startAt = Math.min(...mine.map(st=> st.start)), endAt = Math.max(...mine.map(st=> st.end));
    return { ...lane, steps: mine, startAt, endAt, early: plan.serveAt - endAt };
  });
  const startAt = steps.length ? Math.min(...steps.map(st=> st.start)) : plan.serveAt;
  const readyAt = steps.length ? Math.max(...steps.map(st=> st.end)) : plan.serveAt;
  const allDone = steps.length > 0 && steps.every(st=> st.state === 'done');
  return { ...plan, steps, lanes, startAt, readyAt, projected: true, now, allDone, lateBy: readyAt - plan.serveAt,
           done: steps.filter(st=> st.state === 'done').length };
}
/* What the cook is doing and what comes next, from a projection at `now`: the steps going (with how long each has left), whether their hands
   are wanted, and when they are free and what then needs them. A step with no length is a moment, never "going". */
function runStatus(proj, now){
  const open = proj.steps.filter(st=> st.state !== 'done');
  const going = open.filter(st=> st.state === 'running' || (st.end - st.start > 1e-9 && st.start <= now + 1e-9 && st.end > now + 1e-9))
    .sort((a, b)=> a.end - b.end || a.dish - b.dish || a.index - b.index);
  const busyNow = going.filter(needsHands);
  const upcoming = open.filter(st=> needsHands(st) && st.start > now + 1e-9).sort((a, b)=> a.start - b.start || a.dish - b.dish || a.index - b.index);
  const next = upcoming[0] || null;
  const busyUntil = busyNow.length ? Math.max(...busyNow.map(st=> st.end)) : null;
  return {
    remaining: open.length,
    going: going.map(st=> ({ dish: st.dish, label: st.label, left: Math.max(0, st.end - now), handsOff: !!st.handsOff })),
    handsBusy: busyNow.length > 0, busyUntil,
    freeFor: !busyNow.length && next ? next.start - now : null,
    next: next ? { dish: next.dish, label: next.label, at: next.start } : null,
  };
}

/* TIMERS (run sheet PR 4, 24 Oct 2026): what a started step's timer says at `now`, from the step (a projectRun step: started, startedAt, duration,
   state). Counted from the minute START was pressed and the clock, never by adding up ticks, so a tab that was asleep is right on waking; calling
   it twice, or in any order, gives the same answer. The timer runs to the SHORT end of a range ("10-13 min" is due at 10): an early look costs a
   glance, a late one costs the dish (decided 24 Oct). Null where there is nothing to count: not started, done, instant, or open-ended (until done,
   overnight). `now` is a time on the clock in minutes since midnight, so a start more than 12 hours ahead of it means midnight has passed. */
function stepTimer(st, now){
  if(!st || !st.started || st.state === 'done' || typeof st.startedAt !== 'number') return null;
  const d = st.duration;
  if(!d || d.instant || d.openEnded || !(d.min > 0)) return null;
  const n = st.startedAt - now > 720 ? now + 1440 : now;
  const left = st.startedAt + d.min - n;
  return { left: Math.max(0, left), due: left <= 1e-9, range: d.max > d.min + 1e-9, dueAt: st.startedAt + d.min };
}
/* A countdown as a cook reads it: 8:34, or 1:05:00 from an hour up. Whole seconds, rounded UP so it never reads 0:00 before it is due. */
function formatCountdown(minutes){
  const total = Math.max(0, Math.ceil(minutes * 60 - 1e-6));
  const h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
  const two = n=> String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/* The oven a recipe asks for, read from its preheat line (the STEPS section, where the converter writes "Preheat the oven to 195°C
   (fan)"): { temp, fan }, or { why } when it cannot be read, so that recipe is left out of the check and says why. One temperature
   only: a range, or two lines at different temperatures, is not guessed at; neither is gas mark or °F. Measured from the text, not
   marked in it (decided 23 Oct), so it will miss a recipe worded another way, and says so rather than guess. */
function preheatOf(setup){
  const settings = [];
  let sawLine = false, sawRange = false;
  (setup || []).forEach(line=>{
    String(line).split(/[.;]/).filter(seg=> /\bpreheat/i.test(seg) && /\boven\b/i.test(seg)).forEach(seg=>{
      sawLine = true;
      if(/\d{2,3}\s*(?:-|–|—|to)\s*\d{2,3}\s*(?:°|degrees|C\b)/i.test(seg)) sawRange = true;
      const fan = /\bfan\b/i.test(seg);
      [...seg.matchAll(/(\d{2,3})\s*(?:°\s*C|degrees\s*C|C)\b/gi)].forEach(m=> settings.push({ temp: parseInt(m[1], 10), fan }));
    });
  });
  if(!sawLine) return { why: 'no preheat line' };
  if(sawRange) return { why: 'a range of temperatures on the preheat line' };
  const unique = settings.filter((a, i)=> settings.findIndex(b=> b.temp === a.temp && b.fan === a.fan) === i);
  if(unique.length === 0) return { why: 'no temperature in °C on the preheat line' };
  if(unique.length > 1) return { why: 'more than one temperature on the preheat line' };
  return unique[0];
}

/* Which steps want an oven, at what setting, and where that is more settings at once than the kitchen has ovens. `dishes` is
   [{ index, title, setup, steps }] with the plan's steps (planToServe's, on the clock); `ovens` is how many this kitchen has (1 if
   unsaid). A step wants an oven when its label says oven, roast or bake; its setting is its recipe's preheat line. Two dishes at the same
   setting share one oven, so what is "wanted at once" is the number of different settings at a moment. `lanes` is where each step sits,
   one per oven (a setting keeps its oven while it overlaps itself), with any beyond `ovens` marked over; `conflicts` are the stretches
   with too many settings; `omitted` are the recipes with an oven step and no readable preheat. */
const OVEN_STEP = /\b(oven|roast(?:s|ed|ing)?|bak(?:e|es|ed|ing))\b/i;
function ovenUse(dishes, ovens){
  const have = Math.max(1, Math.floor(ovens) || 1);
  const omitted = [], uses = [];
  (dishes || []).forEach(d=>{
    /* A step with no length ("take the dish out of the oven [instant]") is a moment, not time in the oven: it is neither drawn nor counted. */
    const mine = (d.steps || []).filter(st=> OVEN_STEP.test(st.label || '') && st.end - st.start > 1e-9);
    if(!mine.length) return;
    const p = preheatOf(d.setup);
    if(p.why){ omitted.push({ index: d.index, title: d.title, why: p.why }); return; }
    mine.forEach(st=> uses.push({ dish: d.index, title: d.title, label: st.label, start: st.start, end: st.end, temp: p.temp, fan: p.fan, key: `${p.temp}${p.fan ? 'f' : ''}` }));
  });
  uses.sort((a, b)=> a.start - b.start || a.end - b.end);
  const settings = [...new Set(uses.map(u=> u.key))].sort((a, b)=> parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));
  uses.forEach(u=> { u.setting = settings.indexOf(u.key); });
  const marks = [...new Set(uses.flatMap(u=> [u.start, u.end]))].sort((a, b)=> a - b);
  const conflicts = [];
  for(let i = 0; i + 1 < marks.length; i++){
    const a = marks[i], b = marks[i + 1];
    const here = uses.filter(u=> u.start <= a + 1e-9 && u.end >= b - 1e-9);
    const keys = [...new Set(here.map(u=> u.key))].sort();
    if(keys.length <= have) continue;
    const last = conflicts[conflicts.length - 1];
    if(last && Math.abs(last.to - a) < 1e-9 && last.keys.join() === keys.join()) last.to = b;
    else conflicts.push({ from: a, to: b, wanted: keys.length, have, keys, dishes: [...new Set(here.map(u=> u.title))] });
  }
  const lanes = [];
  uses.forEach(u=>{
    const meets = o=> o.start < u.end - 1e-9 && u.start < o.end - 1e-9;
    /* An oven already holding this setting at this moment takes it; else any oven nothing else is in at this moment; else another oven. */
    let lane = lanes.find(l=> l.uses.some(o=> meets(o) && o.key === u.key) && !l.uses.some(o=> meets(o) && o.key !== u.key));
    if(!lane) lane = lanes.find(l=> !l.uses.some(meets));
    if(!lane){ lane = { slot: lanes.length, over: lanes.length >= have, uses: [] }; lanes.push(lane); }
    lane.uses.push(u);
  });
  while(lanes.length < have) lanes.push({ slot: lanes.length, over: false, uses: [] });
  return { ovens: have, lanes, conflicts, omitted, settings: settings.map(k=> ({ key: k, temp: parseInt(k, 10), fan: /f$/.test(k) })) };
}

/* Durations are minutes inside (see extractStepDuration), and read back in whichever unit reads best: whole seconds under
   a minute, minutes under an hour, "Xh" or "Xh Ym" above. Under a minute was "0.3 min" until 11 Oct 2026 (issue #86): a
   20-second step should say 20 sec. Above an hour the minutes are rounded before they are split, so 119.6 is "2h", never
   "1h 60m". Moved here from index.html the same day so the strings have tests; nothing in it touches the page. */
function formatMinutesForDisplay(n){
  const secs = Math.round(n * 60);
  if(secs < 60) return `${secs} sec`;
  const tenths = Math.round(n * 10) / 10;
  if(tenths < 60) return `${tenths % 1 === 0 ? tenths : tenths.toFixed(1)} min`;
  const whole = Math.round(n), h = Math.floor(whole / 60), m = whole % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
/* A range under a minute at both ends says its unit once, "30–45 sec", as "4–5 min" would be written by hand. */
function formatDuration(d){
  if(!d) return '';
  if(d.instant) return 'instant';
  if(d.overnight) return 'overnight';
  if(d.openEnded) return 'until done';
  if(d.min === d.max) return formatMinutesForDisplay(d.min);
  if(Math.round(d.max * 60) < 60) return `${Math.round(d.min * 60)}–${Math.round(d.max * 60)} sec`;
  return `${formatMinutesForDisplay(d.min)}–${formatMinutesForDisplay(d.max)}`;
}


/* ======================= amounts, names, categories ======================= */

/* ------------------------------- Amount parsing ------------------------------- */
function parseFraction(s){
  /* Eighths since 25 Sep 2026 (PR 6b): a source's "⅛ tsp" was no quantity at all. */
  const fracMap = {'¼':0.25,'½':0.5,'¾':0.75,'⅓':1/3,'⅔':2/3,'⅛':0.125,'⅜':0.375,'⅝':0.625,'⅞':0.875};
  s = String(s).trim();
  if(fracMap[s] !== undefined) return fracMap[s];
  let m;
  if(m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/)) return +m[3] ? +m[1] + (+m[2])/(+m[3]) : null;  // "1 1/2"
  if(m = s.match(/^(\d+(?:\.\d+)?)\s?([¼½¾⅓⅔⅛⅜⅝⅞])$/)) return +m[1] + fracMap[m[2]];               // "1½", "1 ½"
  if(s.indexOf('/') !== -1){
    const parts = s.split('/');
    const n = parseFloat(parts[0]), d = parseFloat(parts[1]);
    return (!isNaN(n) && !isNaN(d) && d !== 0) ? n/d : null;
  }
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}
function normalizeUnit(u){
  const map = {
    teaspoon:'tsp', teaspoons:'tsp', tablespoon:'tbsp', tablespoons:'tbsp', cups:'cup',
    gram:'g', grams:'g', gramme:'g', grammes:'g',
    kilogram:'kg', kilograms:'kg', kilo:'kg', kilos:'kg', kgs:'kg',
    millilitre:'ml', millilitres:'ml', milliliter:'ml', milliliters:'ml',
    litre:'l', litres:'l', liter:'l', liters:'l', ltr:'l'
  };
  const lu = (u||'').toLowerCase();
  return map[lu] || lu;
}
/* One base unit per system, so "500 g flour" and "1 kg flour" total instead
   of sitting on the shelf as two separate lines. Metric only, and
   deliberately: mixing grams with ounces would mean picking a system to
   show the total in, and the library is metric throughout. */
const UNIT_BASES = { kg: {unit:'g', factor:1000}, l: {unit:'ml', factor:1000} };
function toBaseUnit(amount, unit){
  const base = UNIT_BASES[unit];
  return base ? { amount: amount * base.factor, unit: base.unit } : { amount, unit };
}
/* And back out again for display: grams up to a kilo stay grams. */
function formatShoppingQty(amount, unit){
  if(unit === 'g' && amount >= 1000) return `${formatAmount(amount/1000)} kg`;
  if(unit === 'ml' && amount >= 1000) return `${formatAmount(amount/1000)} L`;
  return `${formatAmount(amount)}${unit ? ' '+unit : ''}`;
}
/* Turns splitQty's raw quantity string ("500g", "3 tbsp", "1/2 tsp", "4")
   into {amount, unit}. Returns null when it doesn't reduce to a clean
   number — those ingredients still appear, just without a combined total,
   per the deliberate no-AI-guessing rule for this app. */
/* Beyond {amount, unit} it reports the shape, so scaling can rewrite each
   number where it stands: `low`/`high` for a range, `count` for "3 x 125 g"
   (amount is then the whole, 375 g), `upTo` for "up to 500 ml". A range
   buys its upper figure — the shopping list should never leave you short. */
const QTY_PARTS_RE = new RegExp('^(up to\\s+)?(' + QTY_NUM + ')' +
  '(?:\\s*(-|–|—|\\s+to\\s+)\\s*(' + QTY_NUM + '))?' +
  '(?:\\s*x\\s*(' + QTY_NUM + '))?' +
  '(\\s?)([a-zA-Z]*)$', 'i');
function parseIngredientAmount(qtyStr){
  if(!qtyStr) return null;
  const m = String(qtyStr).trim().match(QTY_PARTS_RE);
  if(!m) return null;
  const first = parseFraction(m[2]);
  if(first === null) return null;
  const unit = normalizeUnit(m[7]);
  const base = { unit, upTo: !!m[1], space: m[6] };
  if(m[5] !== undefined){
    const each = parseFraction(m[5]);
    if(each === null) return null;
    return { ...base, amount: first * each, count: first, each };
  }
  if(m[4] !== undefined){
    const high = parseFraction(m[4]);
    if(high === null) return null;
    return { ...base, amount: high, low: first, high, dash: m[3] };
  }
  return { ...base, amount: first };
}
/* Reverses a decimal back to the kind of fraction these recipes are
   written in (0.75 -> "3/4"), since that's the notation the ingredient
   lines themselves use. Falls back to 2 decimal places for anything that
   doesn't land near a common cooking fraction. */
function formatAmount(n){
  if(Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  const whole = Math.floor(n);
  const frac = n - whole;
  const common = [[0.125,'1/8'],[0.25,'1/4'],[1/3,'1/3'],[0.5,'1/2'],[2/3,'2/3'],[0.75,'3/4']];
  let best = null, bestDiff = Infinity;
  common.forEach(([val,label])=>{
    const diff = Math.abs(frac - val);
    if(diff < bestDiff){ bestDiff = diff; best = label; }
  });
  if(bestDiff > 0.05) return String(Math.round(n*100)/100);
  return whole > 0 ? `${whole} ${best}` : best;
}

/* ------------------------------- Categorization -------------------------------
   Keyword-matched, not AI-classified — same "sensible default, not perfect"
   trade-off as the ingredient totalling below. Order matters: more specific
   categories are checked first so e.g. "chicken stock" lands in Pantry via
   "stock" before "chicken" would otherwise pull it into Meat & Fish.

   Two safeguards against matching a preparation *form* instead of the food
   itself (e.g. "minced garlic" or "cloves garlic, minced" landing in Meat &
   Fish because "mince" is a Meat & Fish keyword and a plain substring check
   can't tell "mince" the noun from "minced" the verb):
     1. Common prep/form words are stripped before matching at all — this is
        the real fix, and it's general rather than specific to "mince".
     2. Keyword matching itself uses word boundaries (with a simple optional
        plural), as a safety net for prep words not yet on the strip list —
        "mince" no longer matches inside "minced" even if it slips through. */
const PREP_WORDS = [
  'minced','mince','sliced','diced','chopped','crushed','grated','peeled',
  'ground','crumbled','cubed','shredded','halved','quartered','trimmed',
  'deveined','skinless','boneless','deboned','zested','juiced','melted',
  'softened','beaten','whisked','drained','rinsed','deseeded','stoned',
  'finely','roughly','thinly','thickly','freshly','fresh','fine','coarse'
];
function stripPrepWords(name, words){
  let s = ' ' + String(name||'').toLowerCase() + ' ';
  s = s.replace(/\([^)]*\)/g, ' ');                                  // "(approx. 525 g)", "(skinless and boneless)"
  s = s.replace(/\b(cut|sliced|chopped|diced)\s+into\s+[^,]*/g, ' '); // "sliced into thin strips"
  words.forEach(w=>{ s = s.replace(new RegExp('\\b'+w+'\\b','g'), ' '); });
  s = s.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  return s || String(name||'').toLowerCase(); // don't return empty if we stripped everything
}
function stripPrepWordsForCategorizing(name){
  return stripPrepWords(name, PREP_WORDS);
}
/* Totalling is stricter than categorising about one word: "ground coriander"
   is seed and "coriander" is leaf, and adding them together would put a
   wrong number on the shopping list. Categorising can afford to be loose —
   both belong under Produce either way. */
const AGGREGATION_PREP_WORDS = PREP_WORDS.filter(w=> w !== 'ground');
const SHOPPING_CATEGORIES = [
  { name:'Spices & Seasoning', keywords:['salt','pepper','oregano','cumin','paprika','cinnamon','chilli flakes','chili flakes','cayenne','turmeric','nutmeg','dried thyme','dried rosemary','dried basil','bay leaf','seasoning','garam masala','chilli powder','chili powder','spice','clove','curry powder','harissa'] },
  { name:'Dairy & Eggs', keywords:['cheese','parmesan','feta','cheddar','mozzarella','butter','milk','cream','yogurt','yoghurt','egg','creme fraiche','ghee'] },
  { name:'Pantry', keywords:['oil','flour','cornflour','cornstarch','sugar','honey','vinegar','sauce','stock','rice','pasta','noodle','bread','tin of','can of',
    'passata','gnocchi','linguine','spaghetti','penne','tagliatelle','fusilli','orzo','rigatoni','lasagne'] },
  { name:'Meat & Fish', keywords:['chicken','beef','pork','lamb','turkey','bacon','sausage','mince','fish','salmon','cod','tuna','prawn','shrimp'] },
  { name:'Produce', keywords:['onion','garlic','potato','tomato','lemon','lime','parsley','coriander','cilantro','mint','basil','cucumber','carrot','celery','broccoli','spinach','lettuce','ginger','courgette','aubergine','mushroom','jalapeno','chilli','chili'] },
  /* Last, because this list is also the order of the shopping list's sections and the freezer is the end of a shop.
     Its one keyword is matched first, in AISLE_FIRST, so "frozen chicken" is never claimed by Meat & Fish. */
  { name:'Frozen', keywords:['frozen'] }
];
/* Products whose name holds another aisle's keyword, asked before the
   keyword lists because those stop at the first aisle that matches: "egg"
   put egg noodles with the eggs, "pepper" put hot pepper sauce with the
   spices, "milk" put coconut milk in the fridge. Seen on the live list,
   25 Sep. The names arrive with their accents already folded by
   shoppingLine, so "crème fraîche" is matched as "creme fraiche". */
const AISLE_FIRST = [
  [/\begg noodles?\b/, 'Pantry'],
  [/\b(pepper|hot|chilli|chili) sauces?\b/, 'Pantry'],
  [/\bcoconut (milk|cream)\b/, 'Pantry'],
  /* A line that says frozen is bought frozen, whatever it is (issue #90, 11 Oct 2026). Only the aisle: the word stays in
     the name (NEVER_IGNORE), so a tick already made on "frozen peas" is kept. */
  [/\bfrozen\b/, 'Frozen']
];
function categorizeIngredient(rawName){
  const stripped = stripPrepWordsForCategorizing(rawName);
  for(const [re, aisle] of AISLE_FIRST){ if(re.test(stripped.toLowerCase())) return aisle; }
  for(const cat of SHOPPING_CATEGORIES){
    if(cat.keywords.some(k=> new RegExp('\\b'+k+'(?:e?s)?\\b','i').test(stripped))) return cat.name;
  }
  return 'Other';
}

/* ======================= the ingredient dictionary ======================= */

/* THE MASTER COPY of the app's ingredient dictionary (since 25 Sep 2026, PR 6a).
   converter/ingredient-names.md is generated from this by
   tools/generate-ingredient-names.js, and test/core.test.js fails if the two
   differ, so there is only ever one list to edit: this one. Edit a row here,
   then run the generator and commit both.

   One entry per thing to buy, in its aisle. `name` is what the shopping list
   will call it; `also` is every other wording that totals as the same thing,
   kept as the text a person reads (some cells carry a note in brackets, which
   the readers skip); `countAs` is how a count of it is written, for the
   produce rows where that matters. The cells are kept verbatim from the file
   they came from, so the generated file is byte-identical to the one the
   household decided on 23 Sep (D7, D8, D9).

   The shopping list totals by it since PR 6b (25 Sep 2026): shoppingLine
   below. test/validate-recipes.js and test/ingredient-survey.js read it too,
   through the generated file, to report. *(Until that release this comment
   said the list did not use it yet.)* */
/* Frozen (issue #90, 11 Oct 2026) has no dictionary rows: an ingredient is frozen because its line says so ("frozen peas",
   see AISLE_FIRST), or because a household puts it there in Settings. A dictionary row would name it, and naming is
   what keys the shopping ticks. */
/* `liquid: true` (18 Oct 2026, docs/PLAN-LIQUID-MEASURES.md §2) marks a row whose spoons may become ml: a scaled
   "3 tbsp olive oil" reads "90 ml" from 50 ml, and the list shows such a total in ml. It names nothing, so it keys no
   tick. A row without it is never a liquid, whatever its name says (coconut oil is weighed; a stock cube is not poured). */
const INGREDIENT_AISLES = ["Produce", "Meat & Fish", "Dairy & Eggs", "Pantry", "Spices & Seasoning", "Frozen"];
const INGREDIENT_DICTIONARY = [
  { aisle: "Produce", name: "garlic", also: "garlic clove(s)", countAs: "`3 garlic cloves`" },
  { aisle: "Produce", name: "onion", also: "white onion, brown onion, yellow onion", countAs: "`2 onions`" },
  { aisle: "Produce", name: "red onion", also: "", countAs: "`1 red onion`" },
  { aisle: "Produce", name: "spring onions", also: "scallions, scallion, green onions", countAs: "`1 bunch spring onions`" },
  { aisle: "Produce", name: "red pepper", also: "red bell pepper", countAs: "`1 red pepper`" },
  { aisle: "Produce", name: "green pepper", also: "green bell pepper", countAs: "`1 green pepper`" },
  { aisle: "Produce", name: "red chilli", also: "red chile, red chili, fresh red chilli", countAs: "`2 red chillies`" },
  { aisle: "Produce", name: "fresh ginger", also: "ginger, root ginger, ginger root", countAs: "weight, or `1 piece fresh ginger (5 cm)`" },
  { aisle: "Produce", name: "fresh coriander", also: "coriander, coriander leaves, cilantro, cilantro leaves", countAs: "`1 bunch fresh coriander`" },
  { aisle: "Produce", name: "parsley", also: "curly parsley, flat-leaf parsley, italian parsley, fresh parsley", countAs: "`1 bunch parsley`" },
  { aisle: "Produce", name: "celery", also: "celery stick(s)", countAs: "`2 celery sticks`" },
  { aisle: "Produce", name: "cherry tomatoes", also: "", countAs: "weight" },
  { aisle: "Produce", name: "baby spinach", also: "spinach leaves (when baby)", countAs: "weight" },
  { aisle: "Produce", name: "cucumber", also: "", countAs: "`1 cucumber`" },
  { aisle: "Produce", name: "potatoes", also: "", countAs: "weight" },
  { aisle: "Produce", name: "romaine lettuce", also: "cos lettuce, romaine", countAs: "`1 romaine lettuce`" },
  { aisle: "Produce", name: "aubergines", also: "eggplant", countAs: "`1 aubergine`" },
  { aisle: "Produce", name: "courgettes", also: "zucchini", countAs: "`2 courgettes`" },
  { aisle: "Produce", name: "rocket", also: "arugula", countAs: "weight" },
  { aisle: "Produce", name: "swede", also: "rutabaga", countAs: "`1 swede`" },
  { aisle: "Produce", name: "mangetout", also: "snow peas", countAs: "weight" },
  { aisle: "Produce", name: "pak choi", also: "bok choy, bok choi, pak choy", countAs: "`2 pak choi`" },
  { aisle: "Produce", name: "green beans", also: "string beans, snap beans, french beans", countAs: "weight" },
  { aisle: "Produce", name: "broad beans", also: "fava beans", countAs: "weight" },
  { aisle: "Produce", name: "sugar snap peas", also: "snap peas", countAs: "weight" },
  { aisle: "Produce", name: "sweetcorn", also: "sweet corn, corn kernels", countAs: "weight" },
  { aisle: "Produce", name: "chinese leaf", also: "napa cabbage, chinese cabbage", countAs: "`1 chinese leaf`" },
  { aisle: "Produce", name: "chicory", also: "belgian endive", countAs: "`2 chicory`" },
  { aisle: "Produce", name: "mixed salad leaves", also: "mesclun, mixed salad greens, mixed greens", countAs: "weight" },
  { aisle: "Produce", name: "green chilli", also: "green chile, green chili", countAs: "`2 green chillies`" },
  { aisle: "Produce", name: "beetroot", also: "beets", countAs: "`3 beetroot`" },
  { aisle: "Produce", name: "chard", also: "swiss chard", countAs: "weight" },
  { aisle: "Produce", name: "lemon juice", also: "fresh lemon juice", countAs: "ml or spoons; whole lemons: `1 lemon, juiced`", liquid: true },
  { aisle: "Meat & Fish", name: "chicken breast", also: "chicken breasts, chicken breast fillets, skinless chicken breast" },
  { aisle: "Meat & Fish", name: "chorizo", also: "cooking chorizo (when the source means it)" },
  { aisle: "Meat & Fish", name: "raw king prawns", also: "king prawns (when cooked in the dish), jumbo shrimp" },
  { aisle: "Meat & Fish", name: "prawns", also: "shrimp" },
  { aisle: "Meat & Fish", name: "salmon fillets", also: "tail-end salmon fillets" },
  { aisle: "Meat & Fish", name: "streaky bacon", also: "bacon (in US recipes; in a British one it usually means back bacon, so check)" },
  { aisle: "Meat & Fish", name: "pork fillet", also: "pork tenderloin" },
  { aisle: "Meat & Fish", name: "beef fillet", also: "beef tenderloin" },
  { aisle: "Meat & Fish", name: "back bacon", also: "canadian bacon" },
  { aisle: "Meat & Fish", name: "beef mince", also: "minced beef, ground beef" },
  { aisle: "Meat & Fish", name: "pork mince", also: "minced pork, ground pork" },
  { aisle: "Meat & Fish", name: "lamb mince", also: "minced lamb, ground lamb" },
  { aisle: "Meat & Fish", name: "turkey mince", also: "minced turkey, ground turkey" },
  { aisle: "Meat & Fish", name: "chicken mince", also: "minced chicken, ground chicken" },
  { aisle: "Dairy & Eggs", name: "eggs", also: "egg, large eggs, free-range eggs", note: "write the size in brackets if it matters: `3 eggs (large)`" },
  { aisle: "Dairy & Eggs", name: "butter", also: "salted butter" },
  { aisle: "Dairy & Eggs", name: "unsalted butter", also: "" },
  { aisle: "Dairy & Eggs", name: "double cream", also: "heavy cream, heavy whipping cream, whipping cream is **not** the same", liquid: true },
  { aisle: "Dairy & Eggs", name: "single cream", also: "light cream", liquid: true },
  { aisle: "Dairy & Eggs", name: "soured cream", also: "sour cream" },
  { aisle: "Dairy & Eggs", name: "milk", also: "whole milk, full-fat milk, semi-skimmed milk", liquid: true },
  { aisle: "Dairy & Eggs", name: "skimmed milk", also: "skim milk", liquid: true },
  { aisle: "Dairy & Eggs", name: "natural yoghurt", also: "natural yogurt, plain yoghurt, plain yogurt" },
  { aisle: "Dairy & Eggs", name: "yoghurt", also: "yogurt" },
  { aisle: "Dairy & Eggs", name: "greek yoghurt", also: "greek yogurt" },
  { aisle: "Dairy & Eggs", name: "parmesan", also: "parmesan cheese, parmigiano reggiano" },
  { aisle: "Pantry", name: "vegetable oil", also: "oil, neutral oil, sunflower oil, rapeseed oil, canola oil, cooking oil", liquid: true },
  { aisle: "Pantry", name: "olive oil", also: "extra virgin olive oil", liquid: true },
  { aisle: "Pantry", name: "sesame oil", also: "toasted sesame oil", liquid: true },
  { aisle: "Pantry", name: "coconut oil", also: "" },
  { aisle: "Pantry", name: "plain flour", also: "all-purpose flour, all purpose flour" },
  { aisle: "Pantry", name: "self-raising flour", also: "self-rising flour" },
  { aisle: "Pantry", name: "wholemeal flour", also: "whole wheat flour, whole-wheat flour, wholewheat flour" },
  { aisle: "Pantry", name: "strong white bread flour", also: "bread flour, strong bread flour, strong white flour" },
  { aisle: "Pantry", name: "cornflour", also: "cornstarch" },
  { aisle: "Pantry", name: "baking powder", also: "" },
  { aisle: "Pantry", name: "bicarbonate of soda", also: "baking soda" },
  { aisle: "Pantry", name: "caster sugar", also: "superfine sugar, castor sugar; plain \"sugar\" when the source doesn't say which" },
  { aisle: "Pantry", name: "golden caster sugar", also: "" },
  { aisle: "Pantry", name: "light brown sugar", also: "soft brown sugar, light soft brown sugar" },
  { aisle: "Pantry", name: "dark brown sugar", also: "soft dark brown sugar, dark soft brown sugar" },
  { aisle: "Pantry", name: "icing sugar", also: "powdered sugar, confectioners' sugar, confectioners sugar, confectioner's sugar" },
  { aisle: "Pantry", name: "honey", also: "runny honey", liquid: true },
  { aisle: "Pantry", name: "maple syrup", also: "pure maple syrup", liquid: true },
  { aisle: "Pantry", name: "vanilla extract", also: "pure vanilla extract", liquid: true },
  { aisle: "Pantry", name: "cocoa powder", also: "unsweetened cocoa, unsweetened cocoa powder" },
  { aisle: "Pantry", name: "dark chocolate", also: "" },
  { aisle: "Pantry", name: "peanut butter", also: "smooth peanut butter, creamy peanut butter, crunchy peanut butter" },
  { aisle: "Pantry", name: "almond butter", also: "" },
  { aisle: "Pantry", name: "rolled oats", also: "oats, old-fashioned oats, old fashioned oats, porridge oats, quick-cooking oats, quick cooking oats, quick oats" },
  { aisle: "Pantry", name: "flaked almonds", also: "sliced almonds, slivered almonds" },
  { aisle: "Pantry", name: "ground almonds", also: "almond flour, almond meal" },
  { aisle: "Pantry", name: "raisins", also: "" },
  { aisle: "Pantry", name: "sultanas", also: "golden raisins" },
  { aisle: "Pantry", name: "gelatine", also: "gelatin, powdered gelatin, powdered gelatine" },
  { aisle: "Pantry", name: "chickpea flour", also: "garbanzo bean flour, gram flour, besan" },
  { aisle: "Pantry", name: "vanilla pods", also: "vanilla beans" },
  { aisle: "Pantry", name: "filo pastry", also: "phyllo pastry, phyllo dough, filo dough" },
  { aisle: "Pantry", name: "sponge fingers", also: "ladyfingers, lady fingers, savoiardi" },
  { aisle: "Pantry", name: "pumpkin seeds", also: "pepitas" },
  { aisle: "Pantry", name: "soda water", also: "club soda", liquid: true },
  { aisle: "Pantry", name: "raspberry jam", also: "seedless raspberry jam, soft-set raspberry jam" },
  { aisle: "Pantry", name: "long grain rice", also: "long-grain rice", note: "write the **uncooked** amount, D4" },
  { aisle: "Pantry", name: "rigatoni", also: "dried rigatoni, pasta shapes (when rigatoni)" },
  { aisle: "Pantry", name: "spaghetti", also: "dried spaghetti" },
  { aisle: "Pantry", name: "orzo", also: "dried orzo" },
  { aisle: "Pantry", name: "chopped tomatoes", also: "tinned chopped tomatoes (write `400 g chopped tomatoes (1 tin)`, as the tin is labelled), canned chopped tomatoes, canned diced tomatoes" },
  { aisle: "Pantry", name: "chickpeas", also: "garbanzo beans, garbanzos, chick peas, tinned chickpeas, canned chickpeas" },
  { aisle: "Pantry", name: "haricot beans", also: "navy beans" },
  { aisle: "Pantry", name: "butter beans", also: "lima beans" },
  { aisle: "Pantry", name: "tomato purée", also: "tomato paste" },
  { aisle: "Pantry", name: "sun-dried tomatoes", also: "" },
  { aisle: "Pantry", name: "tomato ketchup", also: "ketchup" },
  { aisle: "Pantry", name: "mayonnaise", also: "mayo" },
  { aisle: "Pantry", name: "gherkins", also: "dill pickles" },
  { aisle: "Pantry", name: "panko breadcrumbs", also: "" },
  { aisle: "Pantry", name: "chicken stock", also: "chicken broth, hot chicken stock", liquid: true },
  { aisle: "Pantry", name: "stock", also: "broth", liquid: true },
  { aisle: "Pantry", name: "stock cubes", also: "bouillon cubes" },
  { aisle: "Pantry", name: "beef stock", also: "beef broth", liquid: true },
  { aisle: "Pantry", name: "vegetable stock", also: "vegetable broth", liquid: true },
  { aisle: "Pantry", name: "light soy sauce", also: "soy sauce", liquid: true },
  { aisle: "Pantry", name: "dark soy sauce", also: "", liquid: true },
  { aisle: "Pantry", name: "oyster sauce", also: "" },
  { aisle: "Pantry", name: "worcestershire sauce", also: "", liquid: true },
  { aisle: "Pantry", name: "chinese rice wine", also: "shaoxing wine, shaoxing rice wine", liquid: true },
  { aisle: "Pantry", name: "white wine", also: "dry white wine", liquid: true },
  { aisle: "Spices & Seasoning", name: "salt", also: "table salt, fine salt" },
  { aisle: "Spices & Seasoning", name: "sea salt", also: "fine sea salt, flaky sea salt, sea salt flakes, flaked sea salt" },
  { aisle: "Spices & Seasoning", name: "black pepper", also: "pepper, ground pepper, ground black pepper, freshly ground black pepper" },
  { aisle: "Spices & Seasoning", name: "white pepper", also: "ground white pepper" },
  { aisle: "Spices & Seasoning", name: "garlic salt", also: "" },
  { aisle: "Spices & Seasoning", name: "garlic powder", also: "" },
  { aisle: "Spices & Seasoning", name: "ground ginger", also: "powdered ginger" },
  { aisle: "Spices & Seasoning", name: "paprika", also: "sweet paprika", note: "not smoked, which is its own item" },
  { aisle: "Spices & Seasoning", name: "smoked paprika", also: "" },
  { aisle: "Spices & Seasoning", name: "chilli flakes", also: "crushed chillies, red pepper flakes, chili flakes, chile flakes, crushed red pepper, crushed red pepper flakes, red chilli flakes" },
  { aisle: "Spices & Seasoning", name: "chilli powder", also: "mild chilli powder, hot chilli powder" },
  { aisle: "Spices & Seasoning", name: "cajun seasoning", also: "cajun spice mix, cajun spice" },
  { aisle: "Spices & Seasoning", name: "dried oregano", also: "oregano, *fresh oregano is its own item*" },
  { aisle: "Spices & Seasoning", name: "ground cumin", also: "cumin (when a powder)" },
  { aisle: "Spices & Seasoning", name: "ground coriander", also: "coriander powder", note: "bare \"coriander\" means the leaf, so write *fresh coriander* for that" },
  { aisle: "Spices & Seasoning", name: "ground cinnamon", also: "cinnamon (when a powder)" },
  { aisle: "Spices & Seasoning", name: "ground turmeric", also: "turmeric" },
  { aisle: "Spices & Seasoning", name: "cardamom pods", also: "green cardamom pods" },
  { aisle: "Spices & Seasoning", name: "whole cloves", also: "cloves (the spice)" },
  { aisle: "Spices & Seasoning", name: "sesame seeds", also: "" },
];

/* ======================= the shopping list (PR 6b) ======================= */

/* How an ingredient line becomes a row on the shopping list, since 25 Sep 2026.
   docs/REVIEW-INGREDIENT-MATCHING-FINDINGS.md is the evidence for every rule
   here; its §3 table is what each was measured against. In short: until this
   release two lines totalled only when their text reduced to the same
   name AND unit, so the whole library planned at once came to 278 rows for
   168 things to buy. These rules, the dictionary above and one row per
   ingredient bring it to the review's recommended shape.

   The pipeline, in order, for the part of a line after its quantity:
     1. brackets go, and the name ENDS AT THE FIRST COMMA: words before it
        describe the product ("chopped tomatoes"), words after it the
        preparation ("tomatoes, chopped");
     2. tail notes go ("to taste", "plus extra for dusting", "optional");
     3. a leading article, size word or COUNT UNIT ("pinch of", "2 cloves",
        "1 small bunch") becomes the unit rather than part of the name;
     4. descriptor words go ("large", "fresh", "ripe") — but NEVER the words
        that change what you buy (NEVER_IGNORE: ground, dried, red, baby…);
     5. singular and plural fold together, on the last word only;
     6. garlic and celery take a trailing count as the unit ("3 garlic
        cloves"); bare "pepper" is black pepper by the spoon, the pinch or to
        taste, and the vegetable when counted, which the dictionary is then
        not asked about (it lists "pepper" as black pepper);
     7. the dictionary is asked; if it knows the name, its name wins;
     8. otherwise preparation words go too ("grated", "finely"), a dangling
        "and"/"or" is dropped, and the dictionary is asked again.
   What is left is the KEY: one per thing to buy, and — since this release —
   what a tick is stored under (shopping_checked.item_key), so a recipe that
   changes tbsp to g keeps its tick.

   Deliberately NOT done, each measured and rejected in the review: guessing
   at "X or Y" lines (invents names), a generic trailing-unit rule (merges
   cinnamon sticks with ground cinnamon), fuzzy matching. Those lines are the
   converter's to fix (PR 6c). No AI at runtime, as always. */

const NEVER_IGNORE = new Set(['ground', 'red', 'green', 'yellow', 'dried', 'dark', 'light', 'unsalted',
  'double', 'single', 'baby', 'plain', 'self-raising', 'spring', 'sea', 'whole', 'frozen', 'cooked',
  'raw', 'full-fat', 'bone-in', 'smoked', 'white', 'black', 'brown', 'sweet', 'hot', 'mild']);
const DESCRIPTOR_WORDS = new Set(['large', 'small', 'medium', 'big', 'extra-large', 'heaped', 'level',
  'generous', 'thumb-sized', 'fresh', 'ripe', 'pure', 'free-range', 'organic', 'good-quality', 'good', 'quality']);
/* Count words that are a unit when they lead the name. Plural forms fold to
   the singular. Garlic and celery carry theirs at the END ("3 garlic
   cloves"), which is named below rather than made a general rule. */
const COUNT_UNITS = { pinch:'pinch', pinches:'pinch', bunch:'bunch', bunches:'bunch', handful:'handful',
  handfuls:'handful', sprig:'sprig', sprigs:'sprig', slice:'slice', slices:'slice', rasher:'rasher',
  rashers:'rasher', piece:'piece', pieces:'piece', chunk:'chunk', chunks:'chunk', head:'head', heads:'head',
  squeeze:'squeeze', squeezes:'squeeze', clove:'clove', cloves:'clove', stick:'stick', sticks:'stick',
  cube:'cube', cubes:'cube', knob:'knob', knobs:'knob', jar:'jar', jars:'jar', pack:'pack', packs:'pack',
  packet:'pack', packets:'pack', tin:'tin', tins:'tin', can:'tin', cans:'tin', dash:'dash', dashes:'dash',
  splash:'splash', splashes:'splash', cm:'cm', sheet:'sheet', sheets:'sheet', stalk:'stalk', stalks:'stalk' };
const TRAILING_COUNT = [[/^garlic cloves?$/, 'garlic', 'clove'], [/^celery (sticks?|stalks?)$/, 'celery', 'stick']];
const TAIL_NOTES = /\b(to taste|to serve|to garnish|to glaze|to finish|for (greasing|brushing|dusting|flaming|frying|the tin)|plus (extra|more)\b.*|optional|if needed|as needed)\b.*$/;
const SPOON_ML = { tsp: 5, tbsp: 15 };

/* Liquids: teaspoons under 15 ml, tablespoons under 50 ml, ml from 50 ml (asked for by the household on 18 Oct 2026;
   converter/conversion-instructions.md §1 writes new recipes that way, and docs/PLAN-LIQUID-MEASURES.md is the plan).
   Which lines are liquids is the hard part: "3 tbsp ground cumin" doubled must not become 90 ml. The dictionary decides
   for a name it knows (`liquid` on its row). For a name it doesn't, only a name ending in a word that is always poured
   counts; the dictionary has no row for the vinegars, fish sauce or water, and leaving those in spoons was the
   alternative. Anything else stays in spoons: a liquid left in spoons is awkward, a paste turned into ml is wrong. */
const LIQUID_NAME = /\b(oil|vinegar|juice|stock|broth|milk|buttermilk|wine|sherry|port|brandy|rum|vodka|gin|whisky|whiskey|beer|cider|sake|mirin|syrup|treacle|honey|water|extract|essence|cordial|liqueur|(fish|hot|soy|worcestershire) sauce)$/;
/* Thick, though its name ends in a liquid's word. (Coconut oil, weighed, has a row of its own without `liquid`.) */
const NOT_LIQUID = /\bcondensed milk$/;
function isLiquidName(key, row){
  if(row) return !!row.liquid;
  return LIQUID_NAME.test(key || '') && !NOT_LIQUID.test(key || '');
}
const LIQUID_TSP_BELOW = 15, LIQUID_ML_FROM = 50;
const halfOf = (ml, per) => Math.round(ml / per * 2) / 2;
/* The unit an amount in ml is written in. The edges are decided after rounding, so 14 ml is "1 tbsp" (not "3 tsp")
   and 49 ml is "50 ml" (not "3 1/2 tbsp", which is 52.5). */
function liquidUnit(ml){
  if(ml < LIQUID_TSP_BELOW && halfOf(ml, 5) * 5 < LIQUID_TSP_BELOW) return 'tsp';
  if(ml < LIQUID_ML_FROM && halfOf(ml, 15) * 15 < LIQUID_ML_FROM) return 'tbsp';
  return Math.round(ml / 5) * 5 < 1000 ? 'ml' : 'L';
}
/* And the number in that unit: spoons to the nearest half (a quarter teaspoon or less as it comes), ml to the nearest
   5, litres to the nearest 50 ml, written as a decimal ("1.25 L"), since a third of a litre is not on a jug. */
function liquidNumber(ml, unit){
  if(unit === 'tsp' || unit === 'tbsp'){
    const half = halfOf(ml, SPOON_ML[unit]);
    return formatAmount(half > 0 ? half : ml / SPOON_ML[unit]);
  }
  if(unit === 'ml') return String(Math.round(ml / 5) * 5);
  return String(Math.round(ml / 50) * 50 / 1000);
}

/* Singular and plural are one name — on the last word, so "chilli flakes"
   and "chilli flake" meet but "peas" never becomes "pea s". The same rule
   test/ingredient-lines.js uses, so the validator and the list agree. */
function foldPlural(name){
  return name.split(' ').map((w, i, a) => {
    if(i !== a.length - 1 || w.length < 4 || /(ss|us|is)$/.test(w)) return w;
    if(/chillies$/.test(w)) return w.slice(0, -2);
    if(/(leaves|loaves|halves)$/.test(w)) return w.slice(0, -3) + 'f';    // bay leaves, not "bay leave"
    if(/ies$/.test(w)) return w.slice(0, -3) + 'y';
    if(/(oes|ches|shes)$/.test(w)) return w.slice(0, -2);
    return w.replace(/s$/, '');
  }).join(' ');
}
/* Accents fold ("purée"), and stray punctuation goes: a "/" or "&" left
   between two words made a name of its own (one word match patched exactly
   that before this release). Hyphens and apostrophes are part of words. */
const squash = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
/* Preparation the older list did not know, from the review's §4.3 table. */
const LEFTOVER_PREP = ['lightly', 'bashed', 'defrosted', 'cored', 'deveined', 'de-veined', 'tail-on', 'tails-on', 'cooled', 'warmed', 'room-temperature'];
const dropWords = (name, set) => { const w = name.split(' ').filter(x => !set.has(x)); return w.length ? w.join(' ') : name; };

/* One product on the shelf under two names: a tin in the UK, a can in the US, so
   "tinned" reads as "canned" (the household's decision, 29 Sep 2026,
   docs/PLAN-NEW-RECIPE-FLOW.md §4). It is applied in three places that must agree
   — here, so a dictionary wording written either way meets a line written either
   way; in shoppingLine, for the list's key; and in fidelityItems, for the source
   check — and only ever to a copy of the text, so what a person wrote is still
   what is shown. It folds this way round so that lines already written "canned"
   keep their keys. */
const foldTin = s => s.replace(/\btinned\b/g, 'canned');

/* The dictionary, indexed. Every "Also written as" spelling that is a plain
   phrase — not a note in brackets, not "(when …)" — points at its row. Built
   through the same steps 1–5 a recipe line goes through, so the two meet. */
function dictionaryKey(phrase){ return foldPlural(dropWords(squash(foldTin(String(phrase).toLowerCase())), DESCRIPTOR_WORDS)); }
/* Which of a row's wordings the index reads. A cell in `also` is a list
   split at commas and semicolons; a piece that carries a note (brackets,
   emphasis, quotes, "when", "not", "check") is advice to the reader and is
   skipped, since it names no single wording. An apostrophe is NOT a note:
   until 29 Sep 2026 it was on this list, which silently switched off
   "confectioners' sugar", the one plain spelling that had one. One function
   so the index and test/core.test.js read the same pieces: the test pins
   what is skipped, so a spelling written and never indexed fails by name. */
const DICTIONARY_NOTE = /[()*"`]|\b(when|not|is|its own|check)\b/i;
function dictionaryPhrases(row){
  const live = [row.name], skipped = [];
  /* Split only at a comma or semicolon outside brackets. Splitting inside one cut
     "bacon (in US recipes; in a British one it usually means back bacon, so
     check)" into three, and the middle piece, with no note word of its own, was
     indexed as a spelling. A note about a plain spelling goes in the row's `note`
     (the October review's F19): glued on in brackets, it hid the spelling, so
     "long-grain rice", "sweet paprika", "coriander powder" and "free-range eggs"
     were written in the table and never indexed. tools/generate-ingredient-names.js
     prints the note back in brackets, so the converter reads what it always did. */
  const pieces = []; let depth = 0, cur = '';
  for(const ch of String(row.also || '')){
    if(ch === '(') depth++;
    else if(ch === ')') depth = Math.max(0, depth - 1);
    if(!depth && (ch === ',' || ch === ';')){ pieces.push(cur); cur = ''; } else cur += ch;
  }
  pieces.push(cur);
  pieces.map(x => x.trim()).forEach(p => {
    if(p) (DICTIONARY_NOTE.test(p) ? skipped : live).push(p);
  });
  return { live, skipped };
}
const DICTIONARY_INDEX = new Map();
INGREDIENT_DICTIONARY.forEach(row => {
  dictionaryPhrases(row).live.forEach(phrase => { const k = dictionaryKey(phrase); if(k && !DICTIONARY_INDEX.has(k)) DICTIONARY_INDEX.set(k, row); });
});
function dictionaryRow(key){ return DICTIONARY_INDEX.get(key) || null; }

/* Whether a line's name is a liquid's (see isLiquidName), after the household's word matches, as the list reads it. */
function liquidLine(rest, parsed, alias){
  const line = shoppingLine(rest, parsed);
  const key = (alias && alias(line.key)) || line.key;
  const row = key !== line.key ? dictionaryRow(key) : (line.dictionary ? dictionaryRow(key) : null);
  return isLiquidName(key, row);
}
/* One line → { key, display, unit, amount, spoon, tail }. `qty` is what
   splitQty took off the front; `parsed` its reading (or null). */
function shoppingLine(rest, parsed){
  /* A bracket that offers a choice ("(or honey)", "(full-fat or
     semi-skimmed)") is kept to show beside the row, so the shopper knows
     the other will do (asked for 27 Sep: honey in the cupboard, maple syrup
     in the recipe). It is never part of the name, so it never splits a row
     or re-keys a tick. */
  const alts = (String(rest || '').match(/\([^)]*\bor\b[^)]*\)/gi) || []).map(b => b.slice(1, -1).trim());
  let text = foldTin(String(rest || '').toLowerCase()).replace(/\([^)]*\)/g, ' ');
  const tailMatch = text.match(TAIL_NOTES);
  const tail = tailMatch ? tailMatch[1].replace(/^(plus|for)\b.*/, '').trim() : '';
  text = text.split(',')[0];
  text = squash(text.replace(TAIL_NOTES, ' '));
  let unit = parsed ? parsed.unit : '';
  let amount = parsed ? parsed.amount : null;
  /* "a pinch of salt", "1 small bunch dill", "2 tins chopped tomatoes". Size
     words may stand between the article and the unit ("a big handful of
     arugula"): until 29 Sep 2026 only a unit straight after the article was
     read, so the size word was dropped and the article left behind, and the name
     became "a handful of arugula" — no amount, and no dictionary row. */
  let words = text.split(' ').filter(Boolean);
  if(amount === null && /^(a|an|one)$/.test(words[0] || '')){
    let k = 1; while(k < words.length - 1 && DESCRIPTOR_WORDS.has(words[k])) k++;
    if(COUNT_UNITS[words[k]]){ amount = 1; words = words.slice(k); }
  }
  while(words.length > 1 && DESCRIPTOR_WORDS.has(words[0])) words = words.slice(1);
  /* "1 heaped tbsp crème fraîche": splitQty took the 1, the size word stood
     between it and the unit, so the unit is still here. */
  if(amount !== null && !unit && words.length > 1 && ['tsp', 'tbsp', 'g', 'kg', 'ml', 'l'].includes(normalizeUnit(words[0]))){
    const u = normalizeUnit(words[0]);
    const b = toBaseUnit(amount, u);
    unit = u; words = words.slice(1);
    if(!SPOON_ML[u]){ amount = b.amount; unit = b.unit; }
  }
  if(words.length > 1 && COUNT_UNITS[words[0]]){
    const cu = COUNT_UNITS[words[0]];
    words = words.slice(1);
    if(words[0] === 'of' && words.length > 1) words = words.slice(1);
    /* A container after a weight ("400 g tin chopped tomatoes") is just the
       container; after a bare number, or on its own, it is the unit. */
    if(!unit){ unit = cu; if(amount === null) amount = 1; }
  }
  let name = foldPlural(dropWords(words.join(' '), DESCRIPTOR_WORDS));
  for(const [re, base, cu] of TRAILING_COUNT){
    if(re.test(name)){ name = base; if(!unit) unit = cu; }
  }
  /* The one context rule the review kept (check 13): bare "pepper" in
     spoons, a pinch or to taste is the seasoning; counted, it is the
     vegetable. */
  /* Counted, it must also stay out of the dictionary, which lists bare
     "pepper" as black pepper: until 25 Sep "2 peppers" totalled as two
     black pepper, under Spices. */
  const vegetable = name === 'pepper' && !(unit === 'tsp' || unit === 'tbsp' || unit === 'pinch' || amount === null);
  if(name === 'pepper' && !vegetable) name = 'black pepper';
  let row = vegetable ? null : dictionaryRow(name);
  if(!row && !vegetable){
    const stripped = squash(dropWords(name, new Set(AGGREGATION_PREP_WORDS.concat(LEFTOVER_PREP))).replace(/\s(and|or|with)$/, '').replace(/^(and|or|with)\s/, ''));
    const folded = foldPlural(stripped);
    row = dictionaryRow(folded);
    if(!row) name = folded;
  }
  const key = row ? dictionaryKey(row.name) : name;
  /* What to show for a name the dictionary doesn't know: the line's own
     wording before its first comma, never the folded key ("chilli flake"). */
  let display = row ? row.name : squash(dropWords(words.join(' '), DESCRIPTOR_WORDS));
  /* foldTin ran on the text the name was cut from, so a line written "tinned
     peaches" showed as "Canned peaches", though foldTin's comment promised the
     person's wording is what is shown (the October review's F45). The key stays
     folded, so it still totals with "canned peaches"; only the shown name is put
     back as it was written. */
  if(!row && /\btinned\b/i.test(String(rest || ''))) display = display.replace(/\bcanned\b/g, 'tinned');
  const base = amount !== null ? toBaseUnit(amount, unit) : null;
  const spoon = SPOON_ML[unit] ? unit : null;
  return {
    key, display, dictionary: !!row, alts,
    unit: base ? (spoon ? 'ml' : base.unit) : '',
    amount: base ? (spoon ? amount * SPOON_ML[unit] : base.amount) : null,
    spoon, tail
  };
}

/* Everything the list knows about one row. `parts` holds one total per unit
   family: grams (kg folded in), ml (litres AND spoons folded in), each count
   unit, and bare counts ('' — "2 chicken breasts"). A row shows every part
   it has, so nothing that cannot honestly be added is lost:
   "Chicken breast — 2 + 400 g". */
function aisleFor(key, display, row){ return aisleAndWhy(key, display, row).aisle; }
/* The aisle and the reason for it, which the review and (PR 7) the lookup say
   out loud: 'dictionary' (a row), 'keyword' (a rule or the keyword lists), or
   'none' (nothing placed it, so Other). 'override' is added by
   aggregateShoppingLines, which is where a household's aisle is applied. */
function aisleAndWhy(key, display, row){
  if(row) return { aisle: row.aisle, why: 'dictionary' };
  /* The vegetable (see shoppingLine), and the colours the dictionary has no
     row for; categorizeIngredient would call any "pepper" a spice. */
  if(key === 'pepper' || /^(yellow|orange|mixed|romano|bell) pepper$/.test(key)) return { aisle: 'Produce', why: 'keyword' };
  /* The wording first, since the keyword lists are written in plurals
     ("chili flakes"; the folded "chili flake" misses), then the folded key,
     which finds what a plural hides ("bay leaves" -> "bay leaf"). */
  const byDisplay = categorizeIngredient(display);
  const aisle = byDisplay !== 'Other' ? byDisplay : categorizeIngredient(key);
  return { aisle, why: aisle === 'Other' ? 'none' : 'keyword' };
}
/* Tablespoons and teaspoons together read as both, largest first: "3 tbsp
   + 2 tsp", where one number of teaspoons ("11 tsp") meant counting them out
   (asked for 25 Sep). Under one tablespoon it stays in teaspoons. */
function spoonsMixed(ml){
  const tbsp = Math.floor(ml / 15 + 1e-9);
  const rest = ml - tbsp * 15;
  if(!tbsp) return `${formatAmount(ml / 5)} tsp`;
  return rest < 1e-6 ? `${tbsp} tbsp` : `${tbsp} tbsp + ${formatAmount(rest / 5)} tsp`;
}
const plural = (unit, n) => (n === 1 || !unit || unit === 'cm') ? unit : (/(ch|sh)$/.test(unit) ? unit + 'es' : unit + 's');
/* What a line with no amount is for, from its own note ("to taste",
   "extra to serve") or, failing that, from the group it sits in: a recipe's
   "garnish" group holds the parmesan and parsley scattered on at the end,
   which is 12 of the library's 20 such lines. */
function unmeasuredPurpose(tail, group){
  if(/\btaste\b/.test(tail)) return 'to taste';
  if(/\b(serve|serving|garnish|finish|top)\b/.test(tail)) return 'to serve';
  if(/\bglaze\b/.test(tail)) return 'to glaze';
  if(!tail && /(serv|garnish|topping|finish|decorat)/i.test(group || '')) return 'to serve';
  return 'extra';
}
/* A liquid's total on the list, by the same thresholds as scaling (18 Oct 2026): spoons under 50 ml, exact rather than
   rounded, since nothing is being rewritten ("1 tbsp + 2 tsp"); from 50 ml, ml, followed by the lines it came from when
   any is in spoons, largest first, so "3 tbsp" in the recipe can be found in the total: "145 ml (100 ml + 3 tbsp)". */
function liquidListText(p){
  if(p.amount < LIQUID_TSP_BELOW) return `${formatAmount(p.amount / 5)} tsp`;
  if(p.amount < LIQUID_ML_FROM) return spoonsMixed(p.amount);
  const total = formatShoppingQty(p.amount, 'ml');
  if(!p.lines.some(l => l.spoon)) return total;
  const each = p.lines.slice().sort((a, b) => b.ml - a.ml)
    .map(l => l.spoon ? `${formatAmount(l.ml / SPOON_ML[l.spoon])} ${l.spoon}` : formatShoppingQty(l.ml, 'ml'));
  return `${total} (${each.join(' + ')})`;
}
function formatShoppingParts(item){
  const out = [];
  const order = ['', 'g', 'ml'].concat(Object.keys(item.parts).filter(u => !['', 'g', 'ml'].includes(u)));
  order.forEach(u => {
    const p = item.parts[u];
    if(!p) return;
    if(u === 'ml' && item.liquid){
      out.push(liquidListText(p));
    } else if(u === 'ml' && p.onlySpoons){
      out.push(p.allTbsp ? `${formatAmount(p.amount / 15)} tbsp` : p.anyTbsp ? spoonsMixed(p.amount) : `${formatAmount(p.amount / 5)} tsp`);
    } else if(u === 'g' || u === 'ml'){
      out.push(formatShoppingQty(p.amount, u));
    } else {
      out.push(`${formatAmount(p.amount)}${u ? ' ' + plural(u, p.amount) : ''}`);
    }
  });
  /* Lines with no amount say what they are for, and in how many recipes:
     "125 g + extra to serve (2 recipes)". Until 25 Sep this read "125 g + 2
     more", which looked like two more of the same 125 g. Measured on the
     whole library that day: 19 of the 20 such lines were to serve, to
     garnish or to taste; the twentieth was an amount written mid-line. */
  const n = recipes => recipes.size > 1 ? ` (${recipes.size} recipes)` : '';
  const measured = out.length > 0;
  ['to serve', 'to glaze', 'to taste', 'extra'].forEach(purpose => {
    const recipes = item.unmeasured && item.unmeasured.get(purpose);
    if(!recipes) return;
    if(purpose === 'extra') { if(measured) out.push('extra' + n(recipes)); }
    else out.push((measured && purpose !== 'to taste' ? 'extra ' + purpose : purpose) + n(recipes));
  });
  return out.join(' + ');
}

/* The list itself, from `lines` = [{ recipeTitle, raw, group }], `group`
   being the recipe group's handle (optional; it says what an unmeasured
   line is for). `alias(key)` is the
   household's word matches (Settings → Word Matches), applied after the rules
   and the dictionary, so a match is an override, never the mechanism.
   Pure: it reads only its arguments. buildShoppingList in index.html gathers
   the lines from the plan and calls this.

   `aisleOverride` (PR 6 of the add-recipe plan, 29 Sep 2026) is the household's
   aisle for a key (Settings → Shopping Aisles), looked up with the key once it
   is final, so it replaces `category` and can never change `key`: no tick is
   ever re-keyed by an aisle. docs/PROPOSAL-AISLE-OVERRIDES.md. */
function aggregateShoppingLines(lines, alias, aisleOverride){
  const byKey = new Map();
  (lines || []).forEach(({ recipeTitle, raw, group }) => {
    const { qty, rest } = splitQty(raw);
    const line = shoppingLine(rest, parseIngredientAmount(qty));
    let key = line.key;
    const aliased = alias ? alias(key) : key;
    let row = line.dictionary ? dictionaryRow(key) : null;
    /* A matched line is shown under the name it was matched to: the
       household said "curly kale" is kale, so the row reads Kale, whichever
       recipe happened to be listed first. */
    let shown = line.display;
    if(aliased && aliased !== key){ key = aliased; row = dictionaryRow(key); shown = key; }
    if(!byKey.has(key)){
      byKey.set(key, { key, row, displays: new Map(), parts: {}, unmeasured: new Map(), unqtyCount: 0, count: 0, recipes: new Set(), altsBy: new Map() });
    }
    const it = byKey.get(key);
    it.count += 1;
    it.recipes.add(recipeTitle);
    it.displays.set(shown, (it.displays.get(shown) || 0) + 1);
    if((line.alts || []).length){
      const own = it.altsBy.get(recipeTitle) || it.altsBy.set(recipeTitle, new Set()).get(recipeTitle);
      line.alts.forEach(a => own.add(a));
    }
    if(line.amount === null){
      it.unqtyCount += 1;
      const purpose = unmeasuredPurpose(line.tail, group);
      (it.unmeasured.get(purpose) || it.unmeasured.set(purpose, new Set()).get(purpose)).add(recipeTitle);
      return;
    }
    const p = it.parts[line.unit] || (it.parts[line.unit] = { amount: 0, onlySpoons: true, allTbsp: true, anyTbsp: false, lines: [] });
    p.amount += line.amount;
    if(line.unit === 'ml'){
      p.lines.push({ ml: line.amount, spoon: line.spoon });
      if(!line.spoon) p.onlySpoons = false;
      if(line.spoon !== 'tbsp') p.allTbsp = false;
      if(line.spoon === 'tbsp') p.anyTbsp = true;
    }
  });
  return Array.from(byKey.values()).map(it => {
    /* The most common spelling wins for a name the dictionary doesn't know;
       on a tie the longer, which is the plural ("3 Carrots", not "3 Carrot"). */
    const display = it.row ? it.row.name : Array.from(it.displays.entries())
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0]))[0][0];
    const own = aisleOverride ? aisleOverride(it.key) : null;
    const placed = own ? { aisle: own, why: 'override' } : aisleAndWhy(it.key, display, it.row);
    const item = {
      key: it.key, name: display.charAt(0).toUpperCase() + display.slice(1), liquid: rowIsLiquid(it),
      category: placed.aisle, aisleWhy: placed.why, parts: it.parts, unmeasured: it.unmeasured, ...rowAlternatives(it),
      unqtyCount: it.unqtyCount, count: it.count, recipes: it.recipes
    };
    item.qtyText = formatShoppingParts(item);
    return item;
  });
}

/* A row is a liquid when its name is one (isLiquidName), or when every line of it that is a volume is written in ml or
   litres, which the converter does only for liquids. "1 tsp cumin" beside "10 ml cumin" is not. */
function rowIsLiquid(it){
  if(isLiquidName(it.key, it.row)) return true;
  const ml = it.parts.ml;
  return !!(ml && ml.lines.length && ml.lines.every(l => !l.spoon));
}

/* A recipe's choice belongs to that recipe (decided 28 Sep). "Butter (or
   oil)" in a stir-fry says oil will do in the stir-fry, and nothing about
   the cake on the same row; shown against the whole row it
   read as advice for all six recipes. So `alts` holds only what EVERY
   recipe on the row offers, shown beside the name, and `recipeAlts` the
   rest, shown beside the recipe that offered it. Measured that day on the
   planned 6c-2 library: 11 of the 20 rows with a choice were shared with
   recipes that never offered it. */
function rowAlternatives(it){
  const offers = Array.from(it.altsBy.values());
  const everyone = offers.length === it.recipes.size
    ? Array.from(offers[0] || []).filter(a => offers.every(s => s.has(a)))
    : [];
  const recipeAlts = Array.from(it.altsBy, ([recipe, set]) => ({ recipe, alts: Array.from(set).filter(a => !everyone.includes(a)) }))
    .filter(r => r.alts.length);
  return { alts: everyone, recipeAlts };
}

/* The words a household's word match (stored before this release, keyed by
   the old normaliser's output) means now: the same pipeline, so a match made
   for "carrot and" still applies to the carrot. Settings shows what was
   stored; the list uses this. No data is rewritten. */
function shoppingKeyForName(name){ return shoppingLine(name, null).key; }

/* ======================= serving calls and sides (#87) ======================= */

/* "Rice, to serve" or "serve with rice or naan" (#87, 13 Oct 2026, docs/PLAN-SIDES.md §4.2). servingCalls reports what a
   recipe asks to be served with; matchSides says which of the household's Side recipes would do. Detect broadly, offer
   narrowly: "lime wedges, to serve" is heard and simply matches no side, so there is no stop-list of garnishes.
   The ingredient tail is read here and never added to TAIL_NOTES: that would change how ingredients are named and re-key
   the household's ticks. Prose patterns need "with", "alongside", "over" or "on a bed of" after "serve", so "serve
   immediately", "serve on warmed plates" and "to serve 4" are never heard. */
const SERVE_TAIL = /\b(to serve(?!\s*\d)|for serving|to accompany|on the side)\b/i;
const SERVE_PROSE = [
  /\bserved?\s+(?:it\s+|this\s+|them\s+)?(?:with|alongside|over|on a bed of)\s+([^.;:!?()]+)/gi,
  /\bwith\s+([^.;:!?(),]+?)\s+on the side\b/gi,
  /([^.;:!?(),]+?)\s+to accompany\b/gi,
  /\baccompanied by\s+([^.;:!?()]+)/gi,
];
/* "Crusty bread for dipping", "rice to soak up the juices": what follows is why, not what. */
const SERVE_CUT = /\s+(?:for|to|if|while|when|as|so)\s.*$/;
const SERVE_LEAD = /^(?:(?:a bed of|a little|a few|plenty of|lots of|some|extra|an|a)\s+)+/; // longest first: "a bed of" before "a"
function servingItems(text){
  return String(text).toLowerCase().replace(SERVE_CUT, '').split(/,|\s+and\/or\s+|\s+or\s+|\s+and\s+/)
    .map(x => squash(x.trim().replace(SERVE_LEAD, ''))).filter(Boolean);
}
function servingCalls(parsed){
  const calls = [];
  (parsed && parsed.groups || []).forEach(g => (g.items || []).forEach(raw => {
    if(!SERVE_TAIL.test(raw)) return;
    const { qty, rest } = splitQty(raw);
    const key = shoppingLine(rest.replace(/\b(to accompany|on the side|for serving)\b.*$/i, ' '), parseIngredientAmount(qty)).key;
    if(key) calls.push({ items: [key], where: 'ingredient' });
  }));
  const prose = (text, where) => SERVE_PROSE.forEach(re => {
    for(const m of String(text).matchAll(re)){ const items = servingItems(m[1]); if(items.length) calls.push({ items, where }); }
  });
  (parsed && parsed.stages || []).forEach(st => st.forEach(op => prose(op.label || '', 'step')));
  (parsed && parsed.setup || []).forEach(l => prose(l, 'step'));
  Object.values(parsed && parsed.notes || {}).forEach(lines => (lines || []).forEach(l => prose(l, 'notes')));
  return calls;
}
/* OFTEN WITH (#142, 13 Oct 2026, docs/PLAN-SIDES.md §9): the recipes the household has grouped with this one, i.e. its
   meal-prep pairings. Groups only, not days that merely held both or the diary: a group is the household saying "these are
   cooked together". `times` counts distinct days (two groups on one day are one pairing), `last` is the latest; most times
   first, then most recent, then the order given. Library, day and course are the page's to filter, as for matchSides. */
function groupedWith(recipeId, groups){
  const seen = new Map();
  (groups || []).forEach(g=>{
    const ids = new Set(g && g.recipeIds || []);
    if(!ids.has(recipeId)) return;
    ids.forEach(id=>{
      if(id === recipeId) return;
      const e = seen.get(id) || { id, days: new Set(), last: '' };
      e.days.add(g.dateIso);
      if(String(g.dateIso) > e.last) e.last = String(g.dateIso);
      seen.set(id, e);
    });
  });
  return [...seen.values()].map(e=> ({ id: e.id, times: e.days.size, last: e.last }))
    .sort((a, b)=> b.times - a.times || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0));
}
/* Words that describe how it is served, not what it is: "steamed rice" is any rice side. */
const SIDE_DESCRIPTORS = new Set(['steamed', 'plain', 'warm', 'cooked', 'crusty', 'fresh', 'fluffy']);
const sideWords = name => squash(String(name || '').toLowerCase()).split(' ').filter(w => w && !SIDE_DESCRIPTORS.has(w)).map(w => foldPlural(w));
/* Score 3: the item is the side's title or a keyword; 2: every word of a two-word-or-longer item is there; 1: the item's
   last word, its head noun, is ("rice" → "Coconut rice"). Only course=Side recipes, never the recipe itself; two sides per
   alternative and three per dish, ties in the order given (the page gives most-cooked first). Advice only. */
function matchSides(calls, sides, selfId){
  const cands = (sides || []).filter(s => s && s.id !== selfId && String(s.course || '').toLowerCase() === 'side')
    .map(s => { const names = [s.title, ...(s.keywords || [])].map(sideWords).filter(n => n.length);
      return { id: s.id, names: names.map(n => n.join(' ')), words: new Set(names.flat()) }; });
  const out = [];
  (calls || []).forEach(c => (c.items || []).forEach(item => {
    const w = sideWords(item);
    if(!w.length) return;
    const scored = cands.map(s => ({ s, score: s.names.includes(w.join(' ')) ? 3
      : w.length > 1 && w.every(x => s.words.has(x)) ? 2 : s.words.has(w[w.length - 1]) ? 1 : 0 }))
      .filter(x => x.score).sort((a, b) => b.score - a.score).slice(0, 2);
    scored.forEach(({ s, score }) => {
      if(out.length >= 3 || out.some(o => o.sideId === s.id)) return;
      out.push({ item, sideId: s.id, score });
    });
  }));
  return out;
}

/* Pairs worth asking about, strictly (review §2.6): the two names share
   their last word, one has exactly one word more, and that word is not one
   that changes what you buy. Measured: none wrong, where the old substring
   rule was wrong 35 times in 103. `isSettled(a, b)` says whether the
   household has already answered. */
function strictMatchSuggestions(items, isSettled){
  const keys = items.map(i => i.key);
  const counts = new Map(items.map(i => [i.key, i.count]));
  const out = [];
  const seen = new Set();
  keys.forEach(a => {
    const aw = a.split(' ');
    keys.forEach(b => {
      if(a === b) return;
      const bw = b.split(' ');
      if(bw.length !== aw.length + 1) return;
      if(aw[aw.length - 1] !== bw[bw.length - 1]) return;
      const extra = bw.filter(w => !aw.includes(w));
      if(extra.length !== 1 || !aw.every(w => bw.includes(w)) || NEVER_IGNORE.has(extra[0])) return;
      /* The dictionary has already answered any pair it knows a name of: a
         row names one product, so it is asked about only when both names
         are that row. Without this, 5 of the 7 pairs the live library was
         offered were wrong (measured 25 Sep), all of one shape: a product
         the dictionary lists against a bare word ("raspberry jam ~ jam"),
         as was the review's "peanut butter ~ butter". An extra word that is an ingredient in its own right makes
         a different product too ("celery salt"); neither word belongs on
         NEVER_IGNORE, which is about words, not products. */
      const rowA = dictionaryRow(a), rowB = dictionaryRow(b);
      if(((rowA || rowB) && rowA !== rowB) || dictionaryRow(foldPlural(extra[0]))) return;
      const pair = [a, b].sort().join(' || ');
      if(seen.has(pair) || (isSettled && isSettled(a, b))) return;
      seen.add(pair);
      /* The rarer spelling folds into the commoner. On a tie the plainer
         name (b is always the one with the extra word) is kept, so a list
         with one of each never offers to turn "kale" into "curly kale". */
      const ca = counts.get(a) || 0, cb = counts.get(b) || 0;
      const [from, to] = ca < cb ? [a, b] : [b, a];
      out.push({ from, to });
    });
  });
  return out;
}

/* ================= checks where recipes come in (PR 6c-1) ================= */

/* The standard ingredient line: converter/conversion-instructions.md §1 and
   docs/REVIEW-INGREDIENT-MATCHING-FINDINGS.md §4.2. Until 28 Sep these
   checks lived in test/ingredient-lines.js and ran only in a developer
   session; nothing in the app looked at a line, so a converter slip
   reached the library unseen and surfaced weeks later as an odd row on the
   shopping list. They live here now so the app's preview and the
   validators share one copy.

   Each fault says whether the SHOPPING LIST can cope with it. Since PR 6b
   the list drops size words and preparation, and reads a line with no
   amount as "extra to serve", so those are style: the validators report
   them, the preview doesn't nag. The ones it cannot cope with are shown
   in the preview, as warnings that never block a save. */
const PRODUCT_FORM = /^(chopped tomatoes|minced (beef|pork|lamb|turkey|chicken)|flaked almonds)\b/;
const LINE_HINTS = {
  alternative: 'Write the one you usually buy, with the other in brackets: “3 tbsp golden syrup (or honey)”. The list totals the first and shows the other beside it.',
  two: 'One ingredient per line, so each is totalled: “salt, to taste” and “black pepper, to taste” as two lines, in the same group.',
  metric: 'Convert to grams or millilitres, so it totals with the rest of the list.',
  tinMl: 'Tins are weighed in grams, as the label says: “400 g plum tomatoes (1 tin)”.',
  amountInName: 'Put the amount first: “1/2 lemon, zested”.'
};
function ingredientLineFaults(line, qty, rest){
  if(qty === undefined){ const q = splitQty(line); qty = q.qty; rest = q.rest; }
  const out = [];
  const add = (code, text, affectsList) => out.push({ code, text, affectsList });
  const noBrackets = String(rest || '').replace(/\([^)]*\)/g, ' ');
  const segments = noBrackets.split(',').map(x => x.trim());
  const first = segments[0].toLowerCase();
  if(/[¼½¾⅓⅔⅛⅜⅝⅞]/.test(line)) add('fraction', 'uses ½-style fraction', false);
  if(/^\s*[\d.\/\s]+\s*x\s*\d/i.test(line)) add('multiplier', 'multiplier ("3 x …")', false);
  if(/\band\b|&/.test(first) || (segments.length >= 3 && /\band\b/.test(segments[1]))) add('two', 'two ingredients on one line?', true);
  if(/\s(or|and\/or)\s/.test(first)) add('alternative', 'alternative outside brackets', true);
  if(/^(large|small|medium|big|heaped|level|generous|thumb-sized)\b/.test(first)) add('size', 'size word before the name', false);
  if(!PRODUCT_FORM.test(first) && (/^(minced|grated|chopped|diced|sliced|crushed|melted|softened|beaten)\b/.test(first)
     || /^(juice|zest|leaves|stalks)\s+(of|from)\b/.test(first))) add('prep', 'preparation before the name', false);
  /* QTY_UNIT admits only cups, oz and lb of these, so "1 pint milk" splits as
     1 of "pint milk" and the test on qty alone never saw it (the October
     review's F18). The words are looked for at the start of the name too, but
     only after a bare number, so "500 g pound cake" is not a pound; and a stick
     counts only as butter's, never celery's or cinnamon's. */
  if(/\b(cups?|oz|ounces?|lbs?|pounds?|quarts?|pints?|sticks? of butter)\b/i.test(qty)
     || (/^[\d.\/\s]+$/.test(qty || '') && /^(pints?|quarts?|ounces?|pounds?|lbs?|fl\.?\s*oz|sticks?\s+(of\s+)?butter)\b/i.test(first)))
    add('metric', 'not metric (convert cups, oz and lb)', true);
  /* "1 tin chickpeas" is the converter's line for a source that names only the tin (18 Oct 2026, version 2026-10-18.3):
     `tin` is its unit there, as COUNT_UNITS reads it, and no weight is invented. Only a container after a unit is in the
     name ("400 g tin chopped tomatoes"); a can, jar or pack is not one of the converter's units, so is flagged either way. */
  if(qty && /^(tins?|cans?|jars?|packs?|packets?)\b/.test(first) && !(/^tins?\b/.test(first) && /^[\d.\/\s-]+$/.test(qty)))
    add('container', 'container word in the name (put "(1 tin)" in brackets)', false);
  /* New with the move: the two shapes the 6c-2 rewrite found that the list
     gets wrong, where the older checks only called them style. */
  if(/\bml\b/i.test(qty) && /^(tins?|cans?)\b/.test(first)) add('tinMl', 'tin measured in ml', true);
  if(/^(juice|zest|leaves|stalks)\s+(of|from)\s+[\d¼½¾⅓⅔⅛⅜⅝⅞]/.test(first)) add('amountInName', 'amount written inside the name', true);
  if(!qty && !/,.*\bto (taste|serve|glaze|finish)\b/i.test(line) && !/^(pinch|handful|squeeze|knob)\b/i.test(line)) add('noqty', 'no quantity', false);
  return out;
}
/* A rewrite the app can offer with confidence, or null. Only for shapes
   that have one right answer; an alternative or a doubled line needs the
   household's choice, so those get a hint instead (LINE_HINTS). */
function suggestIngredientLine(line){
  const { qty, rest } = splitQty(line);
  const faults = ingredientLineFaults(line, qty, rest).map(f => f.code);
  let m;
  if(faults.includes('tinMl') && (m = String(qty).match(/^([\d.\/\s]+?)\s*ml$/i))){
    const [name, ...after] = String(rest).replace(/^(tins?|cans?)\s+(of\s+)?/i, '').split(',');
    return `${m[1].trim()} g ${name.trim()} (1 tin)${after.length ? ',' + after.join(',') : ''}`;
  }
  if(faults.includes('amountInName') && (m = String(rest).match(/^(juice|zest|leaves|stalks)\s+(?:of|from)\s+(\S+)\s+([^,(]+?)\s*(\([^)]*\))?\s*(,.*)?$/i))){
    const how = { juice: 'juiced', zest: 'zested', leaves: 'leaves only', stalks: 'stalks only' }[m[1].toLowerCase()];
    return `${m[2]} ${m[3].trim()}${m[4] ? ' ' + m[4] : ''}, ${how}${m[5] ? m[5].replace(/^,\s*/, ', ') : ''}`;
  }
  return null;
}

/* Checking a recipe against its source (docs/REVIEW-ARCHITECTURE-FINDINGS.md
   §2 and §4): the converter once swapped Italian seasoning for dried
   oregano, and nothing downstream could see it, because every check looked
   at the shape of a line and none at what it said. This sets the source's
   ingredient list beside the recipe's and shows what differs.

   REBUILT 28 Sep (PR 7e), twice. A real comparison called two different
   things "matched": the source listed one ingredient twice, with the same
   amount, beside a compound "salt and pepper" line, and the recipe carried the
   doubled line once. Probing then found the check blind to ten of eleven faults
   tried. The first rebuild fixed the examples it was written from, and was then
   measured against data nobody wrote for it — the converter's own specification
   and test set, and the dictionary's vocabulary driven through mechanical
   operators (test/core.test.js) — which showed it tailored: it false-alarmed on
   the converter's own "1 pinch X", and on any ingredient the converter had
   restructured across lines. What follows is the model that survived. The rule
   for all of it: never call a pair matched when the check cannot tell, and say
   why. A false alarm costs a glance; a false match costs the recipe.

   The model. What matters is what the source asks for of an INGREDIENT, in
   total, against what the recipe asks for — not how the converter split or
   merged the lines, which is how the shopping list already treats them.
   1. A compound line ("salt and pepper") becomes its parts on both sides; the
      converter is told to write two lines.
   2. Two lines are the SAME ingredient in two tiers. The same name — the
      dictionary's, or the same words — is exact. "The recipe's words are all in
      the source's" (the recipe may say less; a source is chatty) is looser, and
      joins only lines that have no exact partner, or a leftover "pepper" would
      absorb a dropped "red bell pepper". The dictionary can veto the looser tier
      where it knows the two as different products.
   3. Every line of one ingredient, on either side, is one group. Its amounts are
      compared as totals per kind — mass, volume, count, and a pinch as a kind of
      its own however it is written — and a range by both ends, only where a
      difference cannot be a unit conversion (grams with ounces, ml with spoons
      and cups). Cups against grams, a count against a weight, "up to N", anything
      unreadable: unknown, and unknown never warns.
   4. A recipe that keeps everything the source said and adds a qualifier
      ("light" soy sauce for soy sauce) has settled what the source left open,
      which the converter's instructions forbid. Where the dictionary calls the
      two one product that is a SOFT note, listed and counted apart, because the
      dictionary cannot say whether a bare "pepper" (which the converter's own
      example writes as black pepper) or a bare "oil" (which it must not settle)
      was meant; where it does not, it is a hard difference.
   5. Lines with no same-ingredient partner may still be SIMILAR — they share
      words: paired last, always flagged, with what differs.
   6. Nothing is dropped: every line is drawn in a pair or listed on its own.

   What it cannot do. It does not read the method, the groups, the timings or the
   order; it cannot tell that "1 cup" became the wrong number of grams; a recipe
   that swaps the qualifier for another the dictionary calls the same ("vegetable
   oil" for "neutral oil") passes; and a translation the dictionary has no entry
   for is flagged, in proportion to the dictionary's gaps. It narrows what a
   person must check by eye; it does not replace the check. */
const FIDELITY_NOISE = new Set(['a','an','the','of','and','or','to','for','into','about','plus','extra','taste','serve',
  'serving','garnish','optional','g','kg','ml','l','tsp','tbsp','cup','cups','oz','lb','lbs','pound','pounds','ounce','ounces',
  'teaspoon','teaspoons','tablespoon','tablespoons','x','can','tin','jar','pack','packet','inch','cm','at','room','temperature',
  'large','small','medium','heaped','level','fresh','good','quality','whole','piece','pieces','bunch','handful','pinch',
  'clove','cloves','sprig','sprigs','slice','slices','stick','sticks','dash','splash','cut','into','in','on','with','such','as']);
function fidelityWords(line){
  const text = String(line || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[\d¼½¾⅓⅔⅛⅜⅝⅞./-]+/g, ' ');
  const prep = new Set(PREP_WORDS.concat(LEFTOVER_PREP));
  return new Set(squash(text).split(' ').filter(w => w.length > 1 && !FIDELITY_NOISE.has(w) && !prep.has(w)).map(w => foldPlural(w)));
}
/* Every word of a line, brackets included: "(I use udon)" is where a
   source sometimes puts the product the recipe names outright. */
function fidelityWordsAll(line){
  const text = String(line || '').toLowerCase().replace(/[()]/g, ' ').replace(/[\d¼½¾⅓⅔⅛⅜⅝⅞./-]+/g, ' ');
  const prep = new Set(PREP_WORDS.concat(LEFTOVER_PREP));
  return new Set(squash(text).split(' ').filter(w => w.length > 1 && !FIDELITY_NOISE.has(w) && !prep.has(w)).map(w => foldPlural(w)));
}
/* What a line says it wants, comparable only where a difference cannot be a
   unit conversion: mass with mass, volume with volume, a count with a count.
   Spoons and cups are volume (5, 15 and 240 ml). A pinch or a dash is an amount
   of its own kind, however it is written ("a pinch of X", "1 pinch X", "pinch
   X" — the converter's shape is the second), so "1 tsp" against "a pinch" differs.
   A range is kept as its two ends: the converter must keep a range as the source
   gives it, so "2-3" against "2" is a difference. "Up to N" is not one figure,
   and unreadable is never a warning. */
const FIDELITY_SMALL = /^(?:(?:a|an|one)\s+)?(?:(?:small|large|good|generous)\s+)?(pinch|pinches|dash|dashes)\b/i;
const FIDELITY_UNITS = { g: ['mass', 1], kg: ['mass', 1000], oz: ['mass', 28.35], lb: ['mass', 453.6],
  ml: ['volume', 1], l: ['volume', 1000], tsp: ['volume', 5], tbsp: ['volume', 15], cup: ['volume', 240], '': ['count', 1] };
function fidelityAmount(line){
  const { qty, rest } = splitQty(line);
  const a = parseIngredientAmount(qty);
  const small = String(qty ? rest : line).trim().match(FIDELITY_SMALL);
  if(small){
    const n = !qty ? 1 : (a && !a.unit && !a.upTo && a.low === undefined ? a.amount : null);
    if(n === null) return null;
    const word = small[1].toLowerCase().replace(/es$/, '');
    return { kind: 'small', cls: 'small', unit: word, lo: n, hi: n, text: n === 1 ? `a ${word}` : `${n} ${word}es` };
  }
  const u = a && FIDELITY_UNITS[a.unit];
  if(!u || a.upTo) return null;
  return { kind: 'measured', cls: u[0], unit: a.unit, lo: (a.low !== undefined ? a.low : a.amount) * u[1], hi: a.amount * u[1], text: qty };
}
/* Two groups of readings: 'agree', 'differ', or 'unknown' (which never warns).
   Compared as TOTALS per kind of amount, so a "3 tbsp" line the converter split
   into 1 + 2, or two lines it merged, still agrees. Where the two sides share no
   kind, only a pinch against a weight or a volume is a difference. */
function fidelityTotals(list){
  return list.reduce((t, a) => {
    const c = t[a.cls] || (t[a.cls] = { lo: 0, hi: 0, units: new Set() });
    c.lo += a.lo; c.hi += a.hi; c.units.add(a.unit);
    return t;
  }, {});
}
/* The verdict, and the numbers it was reached from: `off` is the kinds of amount that differ (empty when the difference is
   a pinch against a weighed amount), `X` and `Y` the totals of each side. One place for the tolerances, so how much a
   difference is (fidelityDelta) is measured by the same rule that called it one. */
function fidelityCompare(xs, ys){
  if(!xs.length || !ys.length || xs.concat(ys).some(a => !a)) return { verdict: 'unknown', off: [] };
  const X = fidelityTotals(xs), Y = fidelityTotals(ys);
  const shared = Object.keys(X).filter(c => Y[c]);
  const near = (p, q, tol) => Math.abs(p - q) <= tol * Math.max(p, q);
  if(shared.length){
    const off = shared.filter(c => {
      const same = X[c].units.size === 1 && Y[c].units.size === 1 && [...X[c].units][0] === [...Y[c].units][0];
      const tol = same ? 0.02 : 0.12;
      return !(near(X[c].lo, Y[c].lo, tol) && near(X[c].hi, Y[c].hi, tol));
    });
    return { verdict: off.length ? 'differ' : 'agree', off, X, Y };
  }
  const weighed = o => !!(o.mass || o.volume);
  const pinch = (X.small && !Y.small && weighed(Y)) || (Y.small && !X.small && weighed(X));
  return { verdict: pinch ? 'differ' : 'unknown', off: [], X, Y };
}
function fidelityAgree(xs, ys){ return fidelityCompare(xs, ys).verdict; }
/* How far apart a 'differ' is, for the table to say it in words and to put the biggest first (21 Oct 2026): which way,
   by how much in the unit a cook would use, and as a share of the source's. A kind the two sides do not share (a pinch
   against a weight), or the same middle written as a different range, has a direction of its own and no size. */
function fidelityDeltaText(cls, n){
  const halves = x => { const r = Math.max(0.5, Math.round(x * 2) / 2), w = Math.floor(r); return (w ? String(w) : '') + (r % 1 ? (w ? ' ' : '') + '1/2' : ''); };
  if(cls === 'volume') return n >= 50 ? `${Math.round(n / 5) * 5} ml` : n >= 15 ? `${halves(n / 15)} tbsp` : `${halves(n / 5)} tsp`;
  if(cls === 'mass') return n >= 1000 ? `${Math.round(n / 100) / 10} kg` : `${Math.max(1, Math.round(n))} g`;
  return String(Math.max(1, Math.round(n * 2) / 2));
}
function fidelityDelta(cmp){
  if(!cmp || cmp.verdict !== 'differ') return null;
  const cls = cmp.off[0];
  if(!cls) return { dir: 'kind' };
  const mid = t => (t.lo + t.hi) / 2, x = mid(cmp.X[cls]), y = mid(cmp.Y[cls]), diff = y - x;
  if(!(x > 0) || Math.abs(diff) < 1e-9) return { dir: 'range', cls };
  return { dir: diff > 0 ? 'more' : 'less', cls, amount: fidelityDeltaText(cls, Math.abs(diff)), pct: Math.abs(diff) / x };
}
/* A pasted list that says the same measured line more than once. A page that prints each ingredient under the step that
   uses it repeats it, with its whole amount, wherever the list was copied from; so does a recipe that really uses
   2 tbsp of oil twice. The first is the fault the converter once made of it (21 Oct 2026), so the page says so and
   leaves the decision to the person: nothing is dropped from the comparison. Lines with no figure ("salt, to taste")
   repeat legitimately all the time and are not counted. */
function pastedRepeats(lines){
  const seen = new Map();
  (lines || []).forEach(l => {
    const key = String(l).toLowerCase().replace(/\s+/g, ' ').trim();
    if(/[\d¼½¾⅓⅔⅛⅜⅝⅞]/.test(key)) seen.set(key, { line: seen.has(key) ? seen.get(key).line : String(l).replace(/\s+/g, ' ').trim(), n: (seen.has(key) ? seen.get(key).n : 0) + 1 });
  });
  return [...seen.values()].filter(r => r.n > 1);
}
/* The ingredients a recipe writes on two or more lines, for LIBRARY CHECK (21 Oct 2026): the place a converter fault of that
   day hid (a page printing an ingredient's whole amount under each step, read as the step's share on top of an earlier part),
   and the one thing COMPARE WITH SOURCE totals rather than pairs. Only lines whose amounts can be added up count: the same
   product, measured the same kind of way (a weight with a weight, a volume with a volume), because "1/2 tsp butter for the tin"
   beside "180 g butter" is a different use, not a split, and a pinch or a line with no figure ("salt, to taste") repeats
   legitimately all the time. `mixed` is the shape that fault took: two units for one kind (a teaspoon and a tablespoon, or
   millilitres and a tablespoon). Whether a split is wrong cannot be told from the recipe alone; this narrows what to open. */
function splitIngredients(lines){
  const by = new Map();
  (lines || []).forEach(raw => {
    const amt = fidelityAmount(raw);
    if(!amt || amt.kind !== 'measured') return;
    const name = String(splitQty(String(raw).trim()).rest || '').split(',')[0].replace(/\([^)]*\)/g, '').trim();
    const key = name && shoppingKeyForName(name);
    if(!key) return;
    const id = key + '|' + amt.cls;
    const x = by.get(id) || by.set(id, { name: name.toLowerCase(), cls: amt.cls, lines: [], amounts: [], units: new Set() }).get(id);
    x.lines.push(String(raw).trim()); x.amounts.push(amt.text); x.units.add(amt.unit);
  });
  return [...by.values()].filter(x => x.lines.length > 1).map(x => ({ name: x.name, cls: x.cls, lines: x.lines, amounts: x.amounts, mixed: x.units.size > 1 }));
}
/* A line as the check sees it. The recipe's format puts the name before the first
   comma and everything else after it or in brackets (conversion-instructions.md),
   so `words` are the name's words and `all` are every word on the line. "salt and
   pepper" is two items, so that a pinch of each is set against a pinch of each; a
   measured amount on a compound line is ambiguous (each? together?) and reads as
   unknown. */
/* A web page is not in that format. "sliced, slivered, or chopped almonds" is a
   list of alternatives sharing one noun, and before its first comma it names
   nothing, so read as the recipe's format its name was "sliced": no dictionary
   name, no words, and any line mentioning almonds matched it (29 Sep, a real
   comparison, where "ground almonds" was drawn against both almond lines and the
   flaked almonds stood alone). When the text before the first comma names
   nothing, the name is that first alternative with the noun the list ends on:
   "sliced almonds". A line in the recipe's format always names its ingredient
   first (measured 29 Sep: all 126 comma lines in the library do), so this only
   ever reads a source. */
const fidelityName = text => alternativeName(namedFirst(text));
/* "almond flour or almond meal" is two names for one thing, and as a whole the dictionary
   knows neither: when it does not know the whole but knows the first alternative, the first
   is the name (29 Sep, after "ground almonds" was set apart from almonds and a source's
   "almond flour or almond meal" was flagged against it). No line in the library has "or"
   in its name (measured 29 Sep: 0), which the recipe's format keeps in brackets. */
function alternativeName(name){
  const alts = String(name).split(/\s+or\s+/i);
  if(alts.length < 2 || dictionaryRow(shoppingKeyForName(splitQty(name).rest))) return name;
  return dictionaryRow(shoppingKeyForName(splitQty(alts[0]).rest)) ? alts[0] : name;
}
function namedFirst(text){
  const parts = String(text).replace(/\([^)]*\)/g, ' ').split(',');
  /* "Names something" as fidelityItems means it: a content word, or a name the
     dictionary knows ("whole cloves" is all count words). */
  if(parts.length < 2 || fidelityWords(parts[0]).size || dictionaryRow(shoppingKeyForName(splitQty(parts[0]).rest))) return parts[0];
  const prep = new Set(PREP_WORDS.concat(LEFTOVER_PREP));
  const noun = parts[parts.length - 1].trim().replace(/^(?:or|and|&)\s+/i, '').split(/\s+/).filter(w => !prep.has(w.toLowerCase())).join(' ');
  return `${parts[0].trim()} ${noun}`;
}
function fidelityItems(lines){
  const items = [];
  (lines || []).forEach((line, i) => {
    const { rest } = splitQty(line);
    /* "salt and pepper" is two ingredients; "peeled and sliced" is one, and
       "sliced" alone is no ingredient at all — every part must name something:
       a content word, or a name the dictionary knows (its own words may all be
       count words, as in "whole cloves"). */
    const parts = fidelityName(rest).split(/\s+(?:and|&)\s+/i).map(x => x.trim()).filter(Boolean);
    const names = x => fidelityWords(x).size > 0 || !!dictionaryRow(shoppingKeyForName(fidelityName(x)));
    const compound = parts.length > 1 && parts.every(names);
    /* "tinned" is read as "canned" in the words compared (see foldTin), not in
       the line shown: `line` and the label stay as the person wrote them, and
       the key already folds inside shoppingLine. */
    /* "Ground" is a preparation word, but the shopping list keeps it in a name where it
       changes what you buy: "ground almonds" is not almonds, nor "ground caraway" caraway
       seeds (decided by the household 29 Sep, after a comparison drew ground almonds against
       the source's almonds). Where the list's own key keeps it, so does the comparison; where
       the key drops it ("freshly ground pepper" is black pepper), it stays dropped. */
    const make = (text, part, amount) => {
      const key = shoppingKeyForName(fidelityName(splitQty(text).rest));
      const ground = /(^| )ground( |$)/.test(key);
      const words = fidelityWords(foldTin(fidelityName(text).toLowerCase()));
      const all = part ? words : fidelityWordsAll(foldTin(String(text).toLowerCase()));
      if(ground){ words.add('ground'); all.add('ground'); }
      return { i, line, part, label: part ? `${line} (the "${part}" part)` : line, words, all, key, amount };
    };
    if(compound){
      const amt = fidelityAmount(line);
      parts.forEach(p => items.push(make(p, p, amt && amt.kind === 'small' ? amt : null)));
    } else items.push(make(line, null, fidelityAmount(line)));
  });
  return items;
}
const fidelitySubset = (small, big) => small.size > 0 && [...small].every(w => big.has(w));
/* `a` is a source item, `b` a recipe item — always that way round, because the
   tests are one-way. The recipe may say less than its source (a source is chatty),
   and the converter's instructions forbid it saying more: a recipe that keeps
   everything the source said and adds a qualifier ("light" soy sauce for soy
   sauce, "olive" oil for oil) has settled something the source left open.
   Whether that is a difference depends on the dictionary: where it names the two
   as one product they are the SAME ingredient — totalled together, as the shopping
   list totals them — but the recipe is flagged as more specific than its source,
   softly, because the dictionary cannot say whether a bare "pepper" (which the
   converter's own example writes as black pepper) or a bare "oil" (which it must
   not settle) was meant. Where the dictionary does not know them, an addition is
   a hard difference. Translation is different again: "heavy" becomes "double"
   without the source's words surviving, and there the dictionary's name decides. */
const fidelitySpecifies = (a, b) => fidelitySubset(a.words, b.words) && !fidelitySubset(b.words, a.all);
function fidelitySame(a, b){
  if(a.key && a.key === b.key) return true;
  const ra = dictionaryRow(a.key), rb = dictionaryRow(b.key);
  if(ra && rb && ra !== rb) return false;
  return fidelitySubset(b.words, a.all);
}
function sourceFidelity(sourceLines, recipeLines){
  const src = fidelityItems(sourceLines), rec = fidelityItems(recipeLines), isSrc = new Set(src);
  const overlap = (a, b) => [...a.all].filter(w => b.all.has(w)).length;
  const score = (a, b) => a.key && a.key === b.key ? Math.max(overlap(a, b), 1) + 1 : overlap(a, b);
  const rank = (a, b) => ({ agree: 0, unknown: 1, differ: 2 })[fidelityAgree(a.amount ? [a.amount] : [], b.amount ? [b.amount] : [])];
  const pairs = [];
  src.forEach(a => rec.forEach(b => {
    const n = score(a, b);
    if(n > 0) pairs.push({ a, b, n, same: fidelitySame(a, b), r: rank(a, b) });
  }));
  const order = (x, y) => y.n - x.n || x.r - y.r || x.a.i - y.a.i || x.b.i - y.b.i;

  /* An ingredient is every line, on either side, joined by a same-ingredient
     pair. What matters is what the source asks for in TOTAL against what the
     recipe asks for — how the converter split or merged the lines does not — as
     the shopping list already treats it. Which line stands beside which is only
     how the table is drawn. */
  const parent = new Map(src.concat(rec).map(x => [x, x]));
  const find = x => { while(parent.get(x) !== x){ parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  /* Two tiers of "same". A shared name (the dictionary's, or the same words) is
     exact. "The recipe says less than the source" is looser, and joins only lines
     that have no exact partner: a line already matched by name is spoken for, or
     a leftover "pepper" would absorb a dropped "red bell pepper". */
  /* "The same words" is exact too, not only the same key (1 Nov 2026). The key is the shopping list's, and it keeps a tail the
     list cannot read: a page prints "unsalted butter cut into pieces" with no comma, so its key is "unsalted butter cut into
     piece" while the recipe's "unsalted butter, cut into pieces" (the comma ends the name) is "unsalted butter". The two say the
     same words, but with no exact partner the page's line fell to the looser tier, which refuses a line whose only partners
     are spoken for by its sibling, so it was left over while the sibling was set against BOTH recipe lines ("source 90 g;
     recipe 60 g + 90 g"). Both uses of `exact` below also require the same-ingredient test (p.same), so two lines the
     dictionary puts in different rows stay apart however alike their words: the one such pair in the dictionary is the
     vegetable "red pepper" and the chilli flakes "crushed red pepper". */
  const sameWords = (x, y) => x.words.size > 0 && x.words.size === y.words.size && [...x.words].every(w => y.words.has(w));
  const exact = p => (p.a.key && p.a.key === p.b.key) || sameWords(p.a, p.b);
  const spoken = new Set();
  pairs.forEach(p => { if(p.same && exact(p)){ spoken.add(p.a); spoken.add(p.b); } });
  const same = pairs.filter(p => p.same && (exact(p) || (!spoken.has(p.a) && !spoken.has(p.b)))).sort(order);
  same.forEach(p => parent.set(find(p.a), find(p.b)));
  const groups = new Map();
  src.concat(rec).forEach(x => {
    const g = groups.get(find(x)) || groups.set(find(x), { S: [], R: [] }).get(find(x));
    (isSrc.has(x) ? g.S : g.R).push(x);
  });
  const matchedGroups = [...groups.values()].filter(g => g.S.length && g.R.length);
  const inGroup = new Set(matchedGroups.flatMap(g => g.S.concat(g.R)));

  const matched = [], drawn = new Set(), taken = new Set();
  const gone = (x, y) => [...x].filter(w => !y.has(w));
  matchedGroups.forEach(g => {
    const mine = same.filter(p => g.S.includes(p.a));
    const rows = [];
    mine.forEach(p => { if(!taken.has(p.a) && !taken.has(p.b)){ taken.add(p.a); taken.add(p.b); rows.push(p); } });
    mine.forEach(p => { if(!taken.has(p.a)){ taken.add(p.a); rows.push(p); } else if(!taken.has(p.b)){ taken.add(p.b); rows.push(p); } });
    const say = items => items.map(x => x.amount && x.amount.text).filter(Boolean).sort().join(' + ');
    const cmp = fidelityCompare(g.S.map(a => a.amount), g.R.map(b => b.amount));
    const delta = fidelityDelta(cmp);
    /* The commonest way a recipe comes to ask for more than its source is a line that IS the source's whole amount with
       others on top: a page that prints "2 tbsp ponzu" under each step that uses it, read as that step's share (the
       converter's fault of 21 Oct 2026). Said when the recipe is over and one of its lines alone equals what the source
       asks for in total; it is a pointer, and the person decides. */
    const wholeLine = delta && delta.dir === 'more' && g.R.length > 1 && g.R.find(b => b.amount && b.amount.cls === delta.cls
      && Math.abs((b.amount.lo + b.amount.hi) / 2 - (cmp.X[delta.cls].lo + cmp.X[delta.cls].hi) / 2) <= 0.02 * (cmp.X[delta.cls].hi + cmp.X[delta.cls].lo) / 2);
    const check = cmp.verdict === 'differ'
      ? { kind: 'amount', why: `amounts differ: source ${say(g.S)}; recipe ${say(g.R)}`, delta,
          hint: wholeLine ? `One of your lines (${wholeLine.amount.text}) is the source's whole amount, so your other lines come on top of it. The page may repeat the full amount under each step that uses it.` : '' } : null;
    const more = new Set(); rows.filter(p => fidelitySpecifies(p.a, p.b)).forEach(p => gone(p.b.words, p.a.all).forEach(w => more.add(w)));
    const note = more.size ? { kind: 'specific', why: `more specific than the source: the recipe adds ${[...more].sort().join(', ')}` } : null;
    /* A split (one ingredient on more than two lines between the two sides) is one ingredient to the household, so the
       page draws it once: the source's lines on the left, the recipe's on the right, and what they come to. Each row
       of the group shares this object, which is how the page knows they belong together (21 Oct 2026: "3 tbsp oil
       > 1 tbsp oil" and "3 tbsp oil > 2 tbsp oil" read as if the source had asked for two lots of 3 tbsp). The
       amounts are listed in the order the lines are written; `agree` is the verdict the check was drawn from. */
    const split = g.S.length + g.R.length > 2;
    const listed = items => items.slice().sort((x, y) => x.i - y.i);
    const sums = items => listed(items).map(x => x.amount && x.amount.text).filter(Boolean).join(' + ');
    const group = split ? {
      source: listed(g.S).map(a => a.line), recipe: listed(g.R).map(b => b.line),
      sourceTotal: sums(g.S), recipeTotal: sums(g.R),
      agree: cmp.verdict
    } : null;
    rows.forEach(p => matched.push({ source: p.a.line, recipe: p.b.line, split, group, check, note }));
  });

  /* What has no same-ingredient partner may still be similar to something: it
     shares words but is not the same. Paired last, and always flagged. */
  const left = pairs.filter(p => !p.same && !inGroup.has(p.a) && !inGroup.has(p.b)).sort(order);
  left.forEach(p => {
    if(drawn.has(p.a) || drawn.has(p.b)) return;
    drawn.add(p.a); drawn.add(p.b);
    const added = gone(p.b.words, p.a.all), had = gone(p.a.words, p.b.all);
    const said = [added.length ? `the recipe adds ${added.join(', ')}` : '', had.length ? `the source has ${had.join(', ')}` : ''].filter(Boolean);
    matched.push({ source: p.a.line, recipe: p.b.line, split: false, note: null, check: { kind: 'wording', why: `not the same wording: ${said.join('; ') || 'different words'}` } });
  });
  return {
    matched,
    sourceOnly: src.filter(a => !inGroup.has(a) && !drawn.has(a)).map(a => a.label),
    recipeOnly: rec.filter(b => !inGroup.has(b) && !drawn.has(b)).map(b => b.label)
  };
}

/* A source's ingredient list as copied from its page and pasted into the
   preview's box (PR 7d) — the answer to the sites that turn the
   source-ingredients function away with a 403, which is half the library. The
   function fetches; this only reads what a person has already put there, so
   it works for any page and needs no network.

   Copying from a page brings the page's furniture with it: tick-box glyphs,
   bullets, blank lines, and section headings ("For the sauce"). The first
   three go without a second thought. A heading goes only when it is certainly
   not an ingredient — no digit anywhere in it, and it ends in a colon, opens
   "For the/a", or is one of the section words. That is narrow on purpose: a
   heading left in shows as a highlighted row the household reads past, while
   an ingredient dropped is a line the check never looked at, and a check that
   quietly loses ingredients is the very fault it exists to catch. */
function pastedIngredientLines(text){
  return String(text || '').split(/\r?\n/)
    .map(l => l.replace(/\u200b/g, '')   // \s already covers a non-breaking space; a zero-width one it does not
      .replace(/^\s*(?:[▢☐☑□◻○●•▪◦‣·]|[-*–—]\s|\[[ xX]?\])\s*/, '').replace(/\s+/g, ' ').trim())
    .filter(l => l && !(!/\d/.test(l) && (/:$/.test(l) || /^for (the|a|an)\b/i.test(l)
      || /^(ingredients?|method|instructions?|directions?|equipment)$/i.test(l)))
      /* The shape READ BY CHAT asks a chat to answer in (1 Nov 2026): a whole block pasted into the Edit form's box brings its
         own label lines with it, which are never ingredients and showed as "missing" rows (a TITLE: line, a READ: line, a
         "RECIPE 3" line, and a "COULD NOT READ" note). */
      && !/^(?:title|read)\s*:/i.test(l) && !/^recipe\s+\d+\s*:?$/i.test(l) && !/^could not read\b/i.test(l));
}

/* READ BY CHAT (1 Nov 2026, docs/PLAN-BULK-VALIDATE.md §5). For the pages the source-ingredients function cannot read (they
   refuse it with a 403), a regular Claude chat with a page reader can: the app writes the prompt, the household pastes it into
   the chat and the chat's reply back, and the reply is read here into ingredient lines that go through the same
   sourceFidelity as every other route. Both functions are pure; the screen is in index.html.

   WHAT THE HOUSEHOLD'S OWN TEST OF THE CHAT SHOWED (31 Oct 2026), which shapes both: a page it could not read came back with
   its title replaced by "COULD NOT READ", so a reply is matched to a recipe by the NUMBER the prompt gave it and never by
   title; and its section headings came back bare ("Cookie Dough"), which pastedIngredientLines keeps as an ingredient, so
   the prompt asks for a colon on every heading. The prompt carries titles and links only, never a recipe's lines, so
   nothing leans the transcription towards what the recipe already says. `items` is [{ n, title, url }]. */
function buildSourcePrompt(items) {
  const pages = (items || []).map(it => `${it.n}. ${it.title} - ${it.url}`).join('\n');
  return [
    'I am checking recipes in a recipe app against the web pages they came from. For each numbered page below, open it and copy its ingredient list EXACTLY as the page prints it.',
    '',
    'Rules:',
    '- Copy, do not edit: no unit conversion, no tidying, no merging of lines, no rewording and no guessing. Keep imperial units and bracketed amounts as printed.',
    "- Ingredients only. Leave out the page's comments, notes, method and adverts.",
    '- Write each section heading (for example "For the sauce") on its own line ending with a colon.',
    '- If you cannot read a page, write COULD NOT READ and the exact reason (for example the error or block message). Never rebuild a list from memory or from another site. If a page is paywalled rather than blocked you may try its web.archive.org copy, but say so on the READ line.',
    '',
    'Pages:',
    pages,
    '',
    'Reply with one code block per page, in this exact shape, each opening with its number from the list above:',
    '',
    '```',
    'RECIPE 1',
    'TITLE: <the title as the page gives it>',
    'READ: yes | no | partly (one short line on how you got it)',
    'INGREDIENTS:',
    '<one ingredient per line, exactly as printed>',
    '```',
    '',
    "After the code blocks, give each page's ingredient-line count and name any line you were unsure of or changed, however slightly."
  ].join('\n');
}

/* A pasted reply into one result per item, in the order sent: { n, status, lines, why }.
   status 'read' (lines are the page's list), 'partly' (the chat said it read only part; the caller never validates it),
   'unread' (the chat said it could not, or gave no ingredient lines) or 'missing' (no block for this number). `unmatched`
   lists the numbers in the reply that the prompt did not have. Tolerant of what a chat does around the shape it was asked
   for: bold or heading marks on the RECIPE and INGREDIENTS lines, bullets and ticks on ingredient lines (pastedIngredientLines),
   text before, between and after the code blocks. Fenced blocks are the reply when any holds a RECIPE line, so the notes
   the prompt asks for after them are never read as ingredients; with no fences the text is read whole and cut at the first
   line that starts those notes. The first block for a number wins. */
function parseSourceReply(text, items) {
  const wanted = new Map((items || []).map(it => [it.n, it]));
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const isMark = /^[\s*#>_`-]*RECIPE\s+(\d+)\b/i;
  let bodies = [...src.matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)].map(m => m[1]).filter(b => b.split('\n').some(l => isMark.test(l)));
  if (!bodies.length) {
    const lines = src.split('\n');
    const end = lines.findIndex((l, i) => i > 0 && /^[\s*#>_`-]*(?:ingredient[- ]line counts?|line counts?|notes?|lines? (?:i|you)|uncertain|summary)\b/i.test(l) && lines.slice(0, i).some(x => isMark.test(x)));
    bodies = [(end < 0 ? lines : lines.slice(0, end)).join('\n')];
  }
  const sections = [];
  bodies.forEach(body => body.split('\n').forEach(line => {
    const m = line.match(isMark);
    if (m) sections.push({ n: +m[1], rows: [] });
    else if (sections.length) sections[sections.length - 1].rows.push(line);
  }));
  const found = new Map(), unmatched = [];
  sections.forEach(sec => {
    if (!wanted.has(sec.n)) { if (!unmatched.includes(sec.n)) unmatched.push(sec.n); return; }
    if (found.has(sec.n)) return;
    const at = sec.rows.findIndex(l => /^[\s*#>_`-]*INGREDIENTS\s*:?[\s*_]*$/i.test(l));
    const head = at < 0 ? sec.rows : sec.rows.slice(0, at);
    const body = at < 0 ? [] : sec.rows.slice(at + 1);
    const readLine = (head.find(l => /^[\s*_-]*READ\s*:/i.test(l)) || '').replace(/^[\s*_-]*READ\s*:/i, '').replace(/[*_]/g, '').trim();
    const said = [...head, ...body.slice(0, 3)].join('\n');
    const couldNot = /COULD NOT READ/i.test(said) || /^no\b/i.test(readLine);
    const named = [...said.matchAll(/COULD NOT READ[ \t]*[:\-–—]?[ \t]*([^\n]*)/gi)].map(m => m[1].replace(/[*_`]/g, '').trim()).find(x => x);
    const reason = named || readLine.replace(/^no\b[\s:,.-]*/i, '').replace(/[*_`]/g, '').trim();
    if (couldNot) { found.set(sec.n, { n: sec.n, status: 'unread', lines: [], why: reason }); return; }
    const lines = pastedIngredientLines(body.join('\n'));
    if (!lines.length) { found.set(sec.n, { n: sec.n, status: 'unread', lines: [], why: 'the reply has no ingredient lines for this recipe' }); return; }
    found.set(sec.n, { n: sec.n, status: /^partly\b/i.test(readLine) ? 'partly' : 'read', lines, why: readLine });
  });
  return {
    results: (items || []).map(it => found.get(it.n) || { n: it.n, status: 'missing', lines: [], why: 'the reply has no block for this recipe' }),
    unmatched
  };
}

/* Whether a chat's list is a length the recipe's could plausibly be set against: an advice flag the screen shows beside a
   result, never a gate. A list a half or less, or twice or more, of the recipe's own (for a recipe of four lines or more) is
   more likely a page read wrongly than a recipe converted wrongly. Empty string when nothing looks off. */
function replyLengthOff(sourceCount, recipeCount) {
  if (!sourceCount) return 'the reply has no ingredient lines';
  if (recipeCount >= 4 && (sourceCount * 2 <= recipeCount || sourceCount >= recipeCount * 2)) return `${sourceCount} lines against the recipe's ${recipeCount}`;
  return '';
}

/* The household's word matches as the shopping list applies them: each
   side re-normalised through today's rules (so a match stored in older
   words still means the same thing), and one the rules now make anyway
   dropped. Here rather than in the page so tools/remeasure.js applies
   them exactly as the list does. */
/* The household's aisles as the list applies them: each name re-normalised
   through today's rules, as ingredientMatchMap does for word matches, so an
   aisle set on "Sirloin steaks" applies to the "sirloin steak" row. An aisle
   the app does not know is dropped rather than inventing a section. */
function aisleOverrideMap(overrides){
  const map = new Map();
  (overrides || []).forEach(o => {
    const key = shoppingKeyForName(o && o.name);
    if(key && INGREDIENT_AISLES.includes(o.aisle)) map.set(key, o.aisle);
  });
  return map;
}
function ingredientMatchMap(aliases){
  const map = new Map();
  (aliases || []).forEach(a => {
    if(a.kind !== 'ingredient') return;
    const from = shoppingKeyForName(a.alias), to = shoppingKeyForName(a.canonical);
    if(from && to && from !== to) map.set(from, to);
  });
  /* Followed to the end of the chain (the October review's F16). Merge A into B,
     then later B into C: B's own lines went to C but A's still went to B, so a row
     "B" came back holding only A's lines, and MERGE on it wrote B → C again, a
     no-op, so it could never be closed from the list. A cycle (A → B, B → A) stops
     where it would revisit a name, so each name still lands on one row. */
  map.forEach((to, from) => {
    const seen = new Set([from]);
    let end = to;
    while(map.has(end) && !seen.has(end)){ seen.add(end); end = map.get(end); }
    if(seen.has(end)) end = to;
    map.set(from, end);
  });
  return map;
}

/* ================= reviewing a recipe as it comes in (PR 3, 29 Sep 2026) =================
   docs/PLAN-NEW-RECIPE-FLOW.md §5 and §8. Four pure functions behind the add form's
   read-only review: a note about the source, a source link made comparable, a hash of
   the ingredient lines (for PR 5, added now so that PR is smaller), and the review of
   a recipe's ingredient names against the library. Nothing here writes anything, and
   nothing here blocks a save: they return what the page shows as advice. */

/* The converter's one form for a note about the source (conversion-instructions.md
   §1, PR 2): its own line, "⚠️ Source note: …". The line is found by its opening. A
   note counts as a reconstruction only when that SAME line carries one of the words
   below, so a note about something else on the page (an inconsistency in its text) is
   shown as a plain note and does not raise the alarm. The glyph's variation selector
   is optional, since a converter can drop it; the words are the plan's list, kept as
   written: a new one goes in a follow-up, not into the middle of another change. */
const SOURCE_NOTE_LINE = /^\s*(⚠️?\s*)?source note\b/i;
const RECONSTRUCTION_WORDS = /\b(reconstruct\w*|reproduction|reproduced|from memory|could\s?n[o'’]?t\s+(be\s+)?(fetch|read|access)\w*|blocked for|access error|partner version|branded version)\b/i;
function sourceNoteIn(text){
  const line = String(text || '').split(/\r?\n/).find(l => SOURCE_NOTE_LINE.test(l));
  if(line === undefined) return null;
  const m = line.match(RECONSTRUCTION_WORDS);
  return { line: line.trim(), reconstructed: !!m, why: m ? m[0] : '' };
}

/* A source link as a key: two links to the same page written differently compare
   equal (scheme, "www.", a query string, a fragment and a trailing slash all go),
   and anything that is not a link at all comes back empty, so "Personal recipe" in the
   link field can never match another recipe that says the same. */
function normalisedSourceUrl(url){
  const u = String(url || '').trim().toLowerCase()
    .replace(/^https?:\/\//, '').replace(/^www\./, '')
    .split(/[?#]/)[0].replace(/\/+$/, '');
  return u.includes('.') ? u : '';
}

/* FNV-1a, 32 bits, over the lines joined by newlines (UTF-16 code units, which is
   stable and all this needs), as eight hex characters. It says whether the ingredient
   lines changed since something was recorded about them; it is not a security hash. */
function linesHash(lines){
  const s = (lines || []).join('\n');
  let h = 0x811c9dc5;
  for(let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/* What a comparison with the source page found, as the two numbers the table shows and the
   recipe records (PR 5 of the add-recipe plan): `hard` is the "N to look at" (lines on one
   side only, and pairs that matched but differ, one group counting once) and `soft` the
   shaded notes, counted apart. One function, so the count drawn and the count recorded
   cannot differ. `f` is what sourceFidelity returns. */
function fidelityCounts(f){
  const flagged = f.matched.filter(m => m.check);
  return {
    hard: f.sourceOnly.length + f.recipeOnly.length + new Set(flagged.map(m => m.check)).size,
    soft: new Set(f.matched.filter(m => m.note).map(m => m.note)).size
  };
}

/* Whether what is recorded on a recipe (its source_check, or null) still describes it.
   'none': nothing recorded, or nothing usable. 'fresh': the ingredient lines now hash to
   what they hashed to when the comparison ran. 'stale': they do not, so the comparison
   was of a recipe that has since changed. The chip in the viewer, the SOURCE section on
   Edit and BEFORE YOU SAVE all read this one rule. A comparison is about the ingredient
   lines only, so a change to a keyword or a method step never makes one stale. */
/* `validated` (30 Sep 2026): the household looked at the comparison and accepted the ingredient list as it
   stands, differences and all (salt taken from the method, a change made on purpose). Kept as the moment
   it was done, and only ever true of a fresh check: the validation is of these lines, so a recipe edited
   since reads as compared before it changed, validation and all. */
function sourceCheckStatus(check, lines){
  if(!check || typeof check !== 'object' || typeof check.linesHash !== 'string' || !check.linesHash) return { state: 'none' };
  const state = check.linesHash === linesHash(lines) ? 'fresh' : 'stale';
  return {
    state, at: check.at, route: check.route,
    hard: check.hard | 0, soft: check.soft | 0, sourceLines: check.sourceLines | 0,
    validated: state === 'fresh' && typeof check.validated === 'string' && check.validated ? check.validated : null
  };
}

/* What the shopping list will make of one recipe's ingredient lines, set against the
   rest of the library: which names it already has and which are new, where each new
   name lands (Other flagged), which existing name a new one probably is (the strict
   rule, new name first), and any library recipe with the same source link.
   `library` is [{ id, title, sourceUrl, lines }]. `alias` and `isSettled` are the
   page's word-match functions, so a settled answer is respected exactly as the list
   respects it. The recipe with id `recipeId` is left out of the library, so editing a
   recipe never finds itself: its own names would otherwise all read as known.
   A pair is offered only where exactly ONE side is new. Two names the library has
   already are not this recipe's business, and two new names from this one recipe are
   the converter's wording, not a match to settle. */
function newRecipeReview({ lines, sourceUrl, recipeId, library, alias, isSettled, aisleOverride }){
  const others = (library || []).filter(r => r.id !== recipeId);
  const asLines = (title, ls) => (ls || []).map(raw => ({ recipeTitle: title, raw }));
  const mine = aggregateShoppingLines(asLines('this recipe', lines), alias, aisleOverride);
  const otherLines = others.flatMap(r => asLines(r.title, r.lines));
  const inLibrary = new Set(aggregateShoppingLines(otherLines, alias).map(i => i.key));
  const names = mine.map(i => ({
    key: i.key, name: i.name, aisle: i.category, aisleWhy: i.aisleWhy, other: i.category === 'Other', isNew: !inLibrary.has(i.key)
  }));
  const isNew = new Set(names.filter(n => n.isNew).map(n => n.key));
  const union = aggregateShoppingLines(asLines('this recipe', lines).concat(otherLines), alias);
  const display = new Map(union.map(i => [i.key, i.name]));
  const sameAs = strictMatchSuggestions(union, isSettled)
    .filter(p => isNew.has(p.from) !== isNew.has(p.to))
    .map(p => {
      const [from, to] = isNew.has(p.from) ? [p.from, p.to] : [p.to, p.from];
      return { from, fromName: display.get(from), to, toName: display.get(to) };
    });
  const mineUrl = normalisedSourceUrl(sourceUrl);
  const duplicates = !mineUrl ? [] : others
    .filter(r => normalisedSourceUrl(r.sourceUrl) === mineUrl)
    .map(r => ({ id: r.id, title: r.title, sourceUrl: r.sourceUrl }));
  return { names, knownCount: names.length - isNew.size, newCount: isNew.size, sameAs, duplicates };
}

/* ======================= several recipes in one text ======================= */

/* The blocks in a combined file of converted recipes (docs/PLAN-BULK-ADD.md §3), in file order.

   Two shapes, because the household's 18 Oct file was the second and the converter's own output is the first:
   - FENCED: if the text has any ``` line, a block is the text between a pair of fences whose first non-blank
     line starts TITLE:. Other fenced text (a shell sample, JSON) is ignored, and so is anything outside the fences.
   - UNFENCED: a block starts at a line that begins TITLE: at column 0 and ends before the next one. A numbered
     heading ("12. Some Title") directly above a TITLE: line with the same title is the file's own label and is
     left out of the block above it. Any other text before the next TITLE: stays with the block above, because
     nothing here can tell prose from the tail of a recipe; the parser's NOT READ list shows what it could not use.

   Nothing inside a block is changed: no trimming of lines, no quote or dash changes (the source's spelling is the
   review's job). Only the unfenced blocks lose trailing blank lines, which were the gap before the next block.

   Returns { blocks, stray }. A block is { text, line, title, unterminated }; `line` is the 1-based line of the
   opening fence (fenced) or of the TITLE: line (unfenced); `unterminated` is a fence that never closed.
   `stray` lists the 1-based lines of column-0 TITLE: lines that ended up in no block (outside the fences of a
   fenced file), so a half-fenced paste says so instead of silently losing recipes.
   test/validate-recipes.js uses this too, so the command line and the app cannot disagree about what a block is. */
function splitRecipeBlocks(text){
  const lines = String(text == null ? '' : text).replace(/^\uFEFF/, '').split(/\r?\n/);
  const titleOf = l => { const m = String(l).trim().match(/^TITLE:\s*(.*?)\s*$/i); return m ? m[1] : null; };
  const isFence = l => /^\s*```/.test(l);
  const blocks = [];
  const inBlock = new Set();
  if(lines.some(isFence)){
    let buf = null, start = 0;
    const close = (unterminated) => {
      const first = buf.find(l => l.trim() !== '');
      if(first !== undefined && titleOf(first) !== null){
        blocks.push({ text: buf.join('\n'), line: start, title: titleOf(first), unterminated });
        for(let k = 0; k < buf.length; k++) inBlock.add(start + k);
      }
      buf = null;
    };
    lines.forEach((l, i) => {
      if(isFence(l)){ if(buf === null){ buf = []; start = i + 1; } else close(false); }
      else if(buf !== null) buf.push(l);
    });
    if(buf !== null) close(true);
  } else {
    const starts = [];
    lines.forEach((l, i) => { if(/^TITLE:/i.test(l)) starts.push(i); });
    starts.forEach((s, n) => {
      let end = n + 1 < starts.length ? starts[n + 1] : lines.length;
      const squash = x => String(x).toLowerCase().replace(/\s+/g, ' ').trim();
      if(n + 1 < starts.length && end - 1 > s){
        const head = lines[end - 1].match(/^\s*\d+[.)]\s+(.+?)\s*$/);
        if(head && squash(head[1]) === squash(titleOf(lines[end]))) end -= 1;
      }
      while(end - 1 > s && lines[end - 1].trim() === '') end -= 1;
      blocks.push({ text: lines.slice(s, end).join('\n'), line: s + 1, title: titleOf(lines[s]), unterminated: false });
      for(let k = s; k < end; k++) inBlock.add(k + 1);
    });
  }
  const stray = [];
  lines.forEach((l, i) => { if(/^TITLE:/i.test(l) && !inBlock.has(i + 1)) stray.push(i + 1); });
  return { blocks, stray };
}

/* ======================= suggestions: INSPIRE ME, the engine (docs/PLAN-INSPIRE-ME.md, slice 1, 11 Nov 2026) =======================
   Pure, like the rest of this file: the page hands in the recipes, what is planned, today's date and a seed, and gets picks back.
   Nothing here writes, and nothing here changes how an ingredient is named: it reads shoppingLine's answer and no more. */

/* "25 min" -> 25 · "1 hr 40" -> 100 · "3 hr" -> 180 · "1 day" -> 1440 */
function parseMinutes(t){
  if(!t) return null;
  const s = String(t).toLowerCase();
  const day = s.match(/(\d+(?:\.\d+)?)\s*day/);
  if(day) return Math.round(parseFloat(day[1]) * 1440);
  const hr = s.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|h)\b/);
  const mn = s.match(/(\d+)\s*(?:mins?|minutes?|m)\b/);
  let total = 0, found = false;
  if(hr){ total += parseFloat(hr[1]) * 60; found = true; }
  if(mn){ total += parseInt(mn[1], 10); found = true; }
  if(hr && !mn){
    const tail = s.slice(s.indexOf(hr[0]) + hr[0].length).match(/(\d+)/);
    if(tail) total += parseInt(tail[1], 10);
  }
  if(found) return Math.round(total);
  const bare = s.match(/(\d+)/);
  return bare ? parseInt(bare[1], 10) : null;
}

/* lowEffortMinutes is the household's choice (11 Nov 2026: at 20, four Mains in five passed) and only the default: an ask may carry
   its own, which is how a setting will reach it. 60 days and the top fifth are unjudged until there is more cooking history. */
const SUGGEST_RULES = { recentDays: 14, notLatelyDays: 60, lowEffortMinutes: 10, popularShare: 0.2, popularMinCooked: 2, weekAttempts: 40 };

/* A recipe's main protein. There is no protein field (it was removed, and Chicken, Fish and the rest became ordinary keywords), and
   keyword coverage differs a great deal between libraries, so the ingredients decide and a keyword only overrides (decided 11 Nov).
   `words` are whole words in a line's name as the shopping list names it, singular; `keywords` are what a household may have tagged. */
const PROTEIN_FAMILIES = [
  { id: 'chicken', label: 'Chicken', words: ['chicken', 'poussin'], keywords: ['chicken'] },
  { id: 'turkey',  label: 'Turkey',  words: ['turkey'], keywords: ['turkey'] },
  { id: 'duck',    label: 'Duck',    words: ['duck'], keywords: ['duck'] },
  { id: 'beef',    label: 'Beef',    words: ['beef', 'brisket', 'oxtail', 'veal', 'bresaola'], keywords: ['beef', 'steak'] },
  { id: 'lamb',    label: 'Lamb',    words: ['lamb', 'mutton'], keywords: ['lamb'] },
  { id: 'pork',    label: 'Pork',    words: ['pork', 'bacon', 'sausage', 'ham', 'gammon', 'chorizo', 'pancetta', 'prosciutto', 'lardon', 'salami', 'nduja', 'chipolata', 'pepperoni'],
    keywords: ['pork', 'bacon', 'sausage', 'sausages', 'chorizo', 'ham', 'gammon'] },
  { id: 'game',    label: 'Game',    words: ['venison', 'rabbit', 'pheasant', 'partridge', 'pigeon'], keywords: ['game', 'venison'] },
  /* Fish, prawns and other seafood are one family (decided 11 Nov 2026: a prawn dish tagged Fish is how the household thinks of it). */
  { id: 'fish',    label: 'Fish',    words: ['fish', 'salmon', 'cod', 'haddock', 'tuna', 'trout', 'mackerel', 'bass', 'bream', 'hake', 'pollock', 'sardine', 'anchovy', 'plaice',
    'sole', 'monkfish', 'halibut', 'kipper', 'coley', 'basa', 'tilapia', 'swordfish', 'herring',
    'prawn', 'shrimp', 'crab', 'mussel', 'squid', 'calamari', 'scallop', 'clam', 'lobster', 'langoustine', 'crayfish', 'octopus', 'seafood'],
    keywords: ['fish', 'salmon', 'tuna', 'cod', 'seafood', 'prawn', 'prawns', 'shellfish'] },
  { id: 'veg',     label: 'Veg',     words: [], keywords: ['veg', 'vegetarian', 'vegan', 'veggie'] }
];
/* A line that names an animal and is not the meat: "chicken stock", "fish sauce", "beef dripping", "vegetarian sausages". These words
   are the guard; a dictionary row's aisle is the second (a row is a decision about that one ingredient). An aisle reached by the keyword
   lists is not asked: they stop at the first word that matches, and "tuna in olive oil" is Pantry by its oil (measured 11 Nov 2026). */
const PROTEIN_NOT_MEAT = /\b(stock|broth|bouillon|cube|gravy|sauce|paste|fat|dripping|lard|gelatine|seasoning|powder|granule|extract|tomato|mushroom|ketchup|cracker|style|free|vegetarian|vegan|veggie|meatless|plant|quorn|tofu|seitan|jackfruit)\b/;
const PROTEIN_NOT_MEAT_AISLES = ['Pantry', 'Spices & Seasoning', 'Dairy & Eggs', 'Produce'];
/* Grams for a counted line ("3 chicken breasts", "6 rashers"), near enough to say which of two meats a dish is mostly made of.
   Never shown and never totalled: it only ranks the families within one recipe. */
const PROTEIN_PIECE_GRAMS = [[/\banchov/, 4], [/\bmeatball/, 30], [/\bwhole\b/, 1500], [/\bbreast/, 170], [/\bthigh/, 110], [/\bdrumstick/, 100], [/\bleg\b/, 250], [/\bfillet/, 140], [/\bsteak/, 200],
  [/\bchop/, 150], [/\bcutlet/, 90], [/\bshank/, 350], [/\bsausage|chipolata/, 60], [/\brasher|bacon|pancetta|prosciutto|ham\b/, 25], [/\bprawn|shrimp/, 15],
  [/\bmussel|clam/, 10], [/\bscallop/, 30]];
const PROTEIN_PIECE_DEFAULT = 120;
function proteinFamilyOfKeyword(keyword){
  const k = String(keyword || '').trim().toLowerCase();
  const fam = PROTEIN_FAMILIES.find(f => f.keywords.includes(k));
  return fam ? fam.id : null;
}
function proteinGrams(line, name){
  if(line.amount === null) return 1;                       // named with no quantity: present, and outweighed by anything measured
  if(line.unit === 'g') return line.amount;
  if(line.unit === 'ml') return line.amount;               // rare for meat; a tin's worth read as its weight
  const hit = PROTEIN_PIECE_GRAMS.find(([re]) => re.test(name));
  return line.amount * (hit ? hit[1] : PROTEIN_PIECE_DEFAULT);
}
/* → { family, by: 'keyword' | 'ingredients' | 'none', weights: {family: grams}, fromIngredients, keywordFamilies }.
   `fromIngredients` is what the lines alone say, kept beside the answer so the measurement can list where a keyword disagrees. */
function mainProtein(recipe, parsed){
  const p = parsed || parseRecipe((recipe && recipe.syntax) || '');
  const weights = {};
  (p.groups || []).forEach(g => (g.items || []).forEach(item => {
    const { qty, rest } = splitQty(item);
    const line = shoppingLine(rest, qty ? parseIngredientAmount(qty) : null);
    const name = `${line.key} ${String(line.display || '').toLowerCase()}`;
    if(PROTEIN_NOT_MEAT.test(name)) return;
    const row = line.dictionary ? dictionaryRow(line.key) : null;
    if(row && PROTEIN_NOT_MEAT_AISLES.includes(row.aisle)) return;
    const words = new Set(name.split(/[^a-z]+/).filter(Boolean).map(w => foldPlural(w)));
    /* "steak", "mince" and "meatballs" with no animal named are beef, as a British recipe means them; with one ("tuna steak", "lamb mince") the animal decides. */
    const fam = PROTEIN_FAMILIES.find(f => f.words.some(w => words.has(w)))
      || ((words.has('steak') || words.has('mince') || words.has('meatball')) ? PROTEIN_FAMILIES.find(f => f.id === 'beef') : null);
    if(!fam) return;
    weights[fam.id] = (weights[fam.id] || 0) + proteinGrams(line, name);
  }));
  const ranked = Object.keys(weights).sort((a, b) => weights[b] - weights[a] || a.localeCompare(b));
  const fromIngredients = ranked[0] || 'veg';
  const keywordFamilies = [...new Set((((recipe && recipe.tags) || {}).keywords || []).map(proteinFamilyOfKeyword).filter(Boolean))];
  let family = fromIngredients, by = ranked.length ? 'ingredients' : 'none';
  if(keywordFamilies.length){
    /* Several protein keywords (a chicken and chorizo dish): the heaviest of them in the lines, else the first written. */
    family = keywordFamilies.slice().sort((a, b) => (weights[b] || 0) - (weights[a] || 0))[0];
    by = 'keyword';
  }
  return { family, by, weights, fromIngredients, keywordFamilies };
}

/* Minutes the cook is busy, from the recipe's own timeline: every step that is not hands off, added up (one pair of hands, so two
   hands-on steps drawn side by side are still both worked). null when it cannot be told: no timing at all, or no step marked hands off,
   since an unmarked recipe reads as hands on throughout, "bake 25 min" included (the run sheet's rule, planToServe's handsKnown). */
function handsOnMinutes(parsed){
  const tl = computeTimeline(parsed.groups || [], parsed.stages || []);
  if(!tl || !tl.steps.some(s => s.handsOff)) return null;
  return Math.round(tl.steps.reduce((sum, s) => sum + (s.handsOff ? 0 : s.end - s.start), 0));
}

/* Dish styles, for "not two pastas in a week": the meal-base keywords, folded so Noodle and Noodles, Stir fry and Stir-fry are one. */
const DISH_STYLES = ['pasta', 'rice', 'risotto', 'orzo', 'noodle', 'curry', 'traybake', 'salad', 'stir-fry', 'soup', 'stew', 'pie', 'gnocchi', 'burger', 'tagine', 'paella',
  'couscous', 'roast', 'pizza', 'taco', 'casserole', 'bake'];
function dishStyles(keywords){
  const out = new Set();
  (keywords || []).forEach(k => {
    const w = String(k || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/^sunday-roast$/, 'roast');
    const s = [w, w.replace(/ies$/, 'y'), w.replace(/es$/, ''), w.replace(/s$/, '')].find(x => DISH_STYLES.includes(x));
    if(s) out.add(s);
  });
  return [...out];
}

function isoDaysApart(fromIso, toIso){
  const a = Date.parse(`${fromIso}T00:00:00Z`), b = Date.parse(`${toIso}T00:00:00Z`);
  return (isNaN(a) || isNaN(b)) ? null : Math.round((b - a) / 86400000);
}
/* Everything the suggester needs to know about one recipe, worked out once (it parses the recipe). `history` is the app's list of
   dates cooked, which already leaves a freezer meal out and counts a dish cooked ahead (SPEC §6.12). */
function suggestionFacts(recipe){
  const parsed = parseRecipe(recipe.syntax || '');
  const tags = recipe.tags || {};
  const history = (recipe.history || []).filter(Boolean).slice().sort();
  const protein = mainProtein(recipe, parsed);
  return {
    id: recipe.id, title: recipe.title, course: String(tags.course || '').toLowerCase(),
    protein: protein.family, proteinBy: protein.by,
    minutes: parseMinutes(recipe.time), handsOn: handsOnMinutes(parsed),
    freezes: (parsed.notes && parsed.notes.freezing || []).length > 0,
    keywords: (tags.keywords || []).map(k => String(k).toLowerCase()), styles: dishStyles(tags.keywords),
    favourite: !!recipe.favourite, timesCooked: history.length, lastCooked: history.length ? history[history.length - 1] : null
  };
}

/* Times cooked at or above which a recipe is POPULAR without being a favourite: the top fifth of those cooked at least twice, ties in.
   Infinity when nothing has been cooked twice, which is most libraries today: POPULAR is then the favourites alone. */
function popularThreshold(facts){
  const counts = facts.filter(f => f.course === 'main' && f.timesCooked >= SUGGEST_RULES.popularMinCooked).map(f => f.timesCooked).sort((a, b) => b - a);
  if(!counts.length) return Infinity;
  return counts[Math.max(0, Math.ceil(counts.length * SUGGEST_RULES.popularShare) - 1)];
}
/* The recipes that fit an ask. ask: { proteins: [family…] (any of), which: 'any' | 'popular' | 'notLately' | 'never', maxMinutes,
   lowEffort (with lowEffortMinutes, else the default), freezes, keywords: [all of] }. ctx: { today: 'YYYY-MM-DD', planned: [ids on the Planner], rejected: [ids swapped away] }.
   Each comes back with `weight`, its share of the chance. */
function suggestPool(facts, ask, ctx){
  ask = ask || {}; ctx = ctx || {};
  const which = ask.which || 'any';
  const off = new Set([...(ctx.planned || []), ...(ctx.rejected || [])]);
  const popularAt = popularThreshold(facts);
  const proteins = ask.proteins || [], keywords = (ask.keywords || []).map(k => String(k).toLowerCase());
  const out = [];
  facts.forEach(f => {
    if(f.course !== 'main' || off.has(f.id)) return;
    const since = f.lastCooked && ctx.today ? isoDaysApart(f.lastCooked, ctx.today) : null;
    /* Cooked in the last fortnight is too soon, unless popular is what was asked for. */
    if(which !== 'popular' && since !== null && since < SUGGEST_RULES.recentDays) return;
    if(proteins.length && !proteins.includes(f.protein)) return;
    if(which === 'popular' && !(f.favourite || f.timesCooked >= popularAt)) return;
    if(which === 'notLately' && !(f.timesCooked > 0 && since !== null && since >= SUGGEST_RULES.notLatelyDays)) return;
    if(which === 'never' && f.timesCooked > 0) return;
    if(ask.maxMinutes && !(f.minutes !== null && f.minutes <= ask.maxMinutes)) return;
    if(ask.lowEffort){
      const busy = f.handsOn !== null ? f.handsOn : f.minutes;
      if(!(busy !== null && busy <= (ask.lowEffortMinutes || SUGGEST_RULES.lowEffortMinutes))) return;
    }
    if(ask.freezes && !f.freezes) return;
    if(keywords.some(k => !f.keywords.includes(k))) return;
    let weight = 1;
    if(which === 'popular') weight = 1 + f.timesCooked + (f.favourite ? 1 : 0);
    else if(which === 'notLately') weight = Math.max(1, since / SUGGEST_RULES.notLatelyDays);
    else if(which === 'any') weight = since === null ? 1.5 : 1 + Math.min(since, 365) / 365;   // never cooked sits in the middle
    out.push({ ...f, weight });
  });
  return out;
}
/* Chance from a seed, so a test can fix it (mulberry32). The page passes a fresh seed for each ANOTHER. */
function seededRandom(seed){
  let a = (Number(seed) || 0) >>> 0;
  return function(){
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function weightedPick(list, rand){
  const total = list.reduce((s, x) => s + x.weight, 0);
  let r = rand() * total;
  for(const x of list){ r -= x.weight; if(r < 0) return x; }
  return list[list.length - 1] || null;
}
/* ONE MEAL and 3 OPTIONS: `count` different recipes by weighted chance. → { picks, fits } where fits is how many recipes fit the ask. */
function suggestMeals(facts, ask, ctx){
  const pool = suggestPool(facts, ask, ctx);
  const rand = seededRandom((ctx || {}).seed);
  const left = pool.slice(), picks = [];
  const count = Math.max(1, (ask && ask.count) || 1);
  while(picks.length < count && left.length){
    const x = weightedPick(left, rand);
    picks.push(x); left.splice(left.indexOf(x), 1);
  }
  return { picks, fits: pool.length };
}

/* A WEEK: one Main for each empty day. ctx.days is the chosen week from today on, in order: { date, recipeIds: [what is planned], away }.
   A day with a dish, or away, is left alone, and what is planned counts: towards ask.atLeast ({ fish: 1, chicken: 2 }), as a neighbour
   for "not the same protein two days running", and as a style already had this week.
   The spread rules give way before a day is left empty: first the style rule, then the neighbour rule, and a family that has run out
   is reported in `short` and its day given to anything that fits. Several shuffles are tried and the one that bent fewest rules kept.
   ask.anyOrder: the dishes will not be put on days in this order (INSPIRE ME's FUTURE WEEK, for the shortlist), so a protein beside itself is no fault and
   the neighbour rule is not applied; the at-least counts and the style rule are.
   → { days: [{ date, pick | null }], short: [{ family, wanted, got }], bent: { style, neighbour } } */
function suggestWeek(facts, ask, ctx){
  ask = ask || {}; ctx = ctx || {};
  const days = ctx.days || [];
  const byId = new Map(facts.map(f => [f.id, f]));
  const plannedIds = days.flatMap(d => d.recipeIds || []);
  const pool = suggestPool(facts, { ...ask, proteins: [] }, { ...ctx, planned: [...(ctx.planned || []), ...plannedIds] });
  const plannedMains = days.map(d => (d.recipeIds || []).map(id => byId.get(id)).filter(f => f && f.course === 'main'));
  const open = days.map((d, i) => (!d.away && !(d.recipeIds || []).length) ? i : -1).filter(i => i >= 0);
  const want = ask.atLeast || {};
  const have = {};
  plannedMains.flat().forEach(f => { have[f.protein] = (have[f.protein] || 0) + 1; });
  const demands = [];
  Object.keys(want).sort().forEach(fam => { for(let n = (have[fam] || 0); n < want[fam]; n++) demands.push(fam); });
  const rand = seededRandom(ctx.seed);
  const shuffle = arr => { const a = arr.slice(); for(let i = a.length - 1; i > 0; i--){ const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  let best = null;
  for(let attempt = 0; attempt < SUGGEST_RULES.weekAttempts; attempt++){
    /* Which open day each required family lands on: the days shuffled, the demands dealt onto the first of them. */
    const order = shuffle(open);
    const demandOf = {};
    shuffle(demands).slice(0, order.length).forEach((fam, k) => { demandOf[order[k]] = fam; });
    const chosen = {};
    const used = new Set(), styles = new Set(plannedMains.flat().flatMap(f => f.styles));
    const bent = { style: 0, neighbour: 0 };
    const proteinsOn = i => i < 0 || i >= days.length ? [] : (chosen[i] ? [chosen[i].protein] : plannedMains[i].map(f => f.protein));
    /* Required days first, so a scarce family is not spent on a free day. */
    const sequence = order.filter(i => demandOf[i]).concat(order.filter(i => !demandOf[i]));
    sequence.forEach(i => {
      const near = new Set(ask.anyOrder ? [] : [...proteinsOn(i - 1), ...proteinsOn(i + 1)]);
      const free = pool.filter(f => !used.has(f.id));
      const tiers = fam => {
        const base = fam ? free.filter(f => f.protein === fam) : free;
        const fresh = base.filter(f => !f.styles.some(s => styles.has(s)));
        return [ [fresh.filter(f => !near.has(f.protein)), null], [base.filter(f => !near.has(f.protein)), 'style'], [base, 'neighbour'] ];
      };
      let pick = null;
      for(const fam of (demandOf[i] ? [demandOf[i], null] : [null])){
        for(const [cands, rule] of tiers(fam)){
          if(!cands.length) continue;
          pick = weightedPick(cands, rand);
          if(rule) bent[rule]++;
          break;
        }
        if(pick) break;
      }
      if(pick){ chosen[i] = pick; used.add(pick.id); pick.styles.forEach(s => styles.add(s)); }
    });
    const got = { ...have };
    Object.values(chosen).forEach(f => { got[f.protein] = (got[f.protein] || 0) + 1; });
    const short = Object.keys(want).sort().filter(fam => (got[fam] || 0) < want[fam]).map(fam => ({ family: fam, wanted: want[fam], got: got[fam] || 0 }));
    const empty = open.filter(i => !chosen[i]).length;
    const score = short.reduce((s, x) => s + (x.wanted - x.got) * 100, 0) + empty * 50 + bent.neighbour * 3 + bent.style;
    if(!best || score < best.score) best = { score, chosen, short, bent };
    if(score === 0) break;
  }
  return {
    days: days.map((d, i) => ({ date: d.date, pick: (best && best.chosen[i]) || null })).filter((d, i) => open.includes(i)),
    short: best ? best.short : [], bent: best ? best.bent : { style: 0, neighbour: 0 }
  };
}

/* So Node can load this file too (test/core.test.js, the validators). In the
   page there is no `module`, and everything above is simply global, as it was
   when it lived in index.html. */
if(typeof module !== 'undefined' && module.exports){
  module.exports = {
    KITCHEN_CORE_VERSION, INGREDIENT_AISLES, INGREDIENT_DICTIONARY,
    splitQty, parseTags, extractStepDuration, parseRecipe,
    withUpdatedHeaderLine, withUpdatedHeaderLines, changedHeaderKeys, splitTimeText, tagsToLine, withUpdatedTitleLine, withUpdatedImageLine,
    scaleRecipeSyntax, applyAlwaysSwaps, buildRows, computeColumns, unusedSplitParts, prepStepFor, withPrepSteps, computeTimeline, lineUpTimelines, ukDate, formatClock, defaultServeAt, planToServe, clashStartShift, needsHands, handsWindows, projectRun, runStatus, stepTimer, formatCountdown, preheatOf, ovenUse, servingCalls, matchSides, groupedWith, formatMinutesForDisplay, formatDuration,
    parseFraction, normalizeUnit, toBaseUnit, formatShoppingQty, parseIngredientAmount,
    formatAmount, stripPrepWords, stripPrepWordsForCategorizing, categorizeIngredient,
    SHOPPING_CATEGORIES, PREP_WORDS, AGGREGATION_PREP_WORDS,
    NEVER_IGNORE, foldPlural, dictionaryRow, dictionaryPhrases, dictionaryKey, shoppingLine, formatShoppingParts, aggregateShoppingLines,
    shoppingKeyForName, strictMatchSuggestions,
    ingredientLineFaults, suggestIngredientLine, LINE_HINTS, sourceFidelity, fidelityWords, fidelityAmount, fidelityAgree, fidelityCompare, fidelityDelta, pastedRepeats, splitIngredients, pastedIngredientLines, ingredientMatchMap, aisleOverrideMap,
    sourceNoteIn, normalisedSourceUrl, linesHash, fidelityCounts, sourceCheckStatus, newRecipeReview,
    buildSourcePrompt, parseSourceReply, replyLengthOff,
    splitRecipeBlocks,
    parseMinutes, SUGGEST_RULES, PROTEIN_FAMILIES, mainProtein, handsOnMinutes, dishStyles, suggestionFacts, popularThreshold, suggestPool, seededRandom, suggestMeals, suggestWeek
  };
}
