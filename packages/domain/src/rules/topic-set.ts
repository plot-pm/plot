/** The plural the earlier vocabulary used for slices, as it appears in story and ticket prose. */
const LEGACY_SLICES_WORD = 'waves';

/** Words that carry no meaning as a topic, and that end no bigram. */
const STOP_WORDS = new Set([
  // Plot implementation terms (too specific to the tool itself)
  'plan', 'plans', 'branch', 'branches', 'wave', LEGACY_SLICES_WORD, 'sprint', 'sprints',
  'story', 'stories', 'board', 'agent', 'agents', 'fleet', 'dispatch',
  'ref', 'refs', 'scan', 'pulse', 'claim', 'claims', 'worktree', 'worktrees',
  'skill', 'skills', 'spoke', 'spokes', 'hub', 'phase', 'phases',
  // Generic software terms (too common across all stories)
  'code', 'file', 'files', 'path', 'paths', 'line', 'lines', 'row', 'rows',
  'column', 'columns', 'section', 'sections', 'page', 'pages', 'tab', 'tabs',
  'data', 'value', 'values', 'field', 'fields', 'key', 'keys', 'item', 'items',
  'list', 'lists', 'array', 'arrays', 'map', 'maps', 'object', 'objects',
  'string', 'strings', 'number', 'numbers', 'type', 'types', 'function', 'functions',
  'error', 'errors', 'warning', 'warnings', 'message', 'messages', 'text', 'texts',
  'state', 'states', 'status', 'config', 'option', 'options', 'setting', 'settings',
  'result', 'results', 'output', 'outputs', 'input', 'inputs', 'response', 'request',
  // Generic nouns that appear everywhere
  'thing', 'things', 'something', 'nothing', 'everything', 'anything',
  'way', 'ways', 'place', 'places', 'point', 'points', 'part', 'parts',
  'time', 'times', 'day', 'days', 'week', 'weeks', 'month', 'year',
  'case', 'cases', 'example', 'examples', 'instance', 'instances',
  'kind', 'kinds', 'sort', 'sorts', 'form', 'forms', 'hand', 'hands',
  'end', 'ends', 'side', 'sides', 'top', 'bottom', 'front', 'back',
  'question', 'questions', 'answer', 'answers', 'problem', 'problems',
  'issue', 'issues', 'reason', 'reasons', 'fact', 'facts', 'idea', 'ideas',
  'word', 'words', 'name', 'names', 'title', 'titles', 'label', 'labels',
  'user', 'users', 'person', 'people', 'body', 'bodies', 'head', 'heads',
  'host', 'hosts', 'server', 'servers', 'client', 'clients',
  // Ordinals and quantities
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'first', 'second', 'third', 'fourth', 'fifth', 'last', 'next', 'single', 'double',
  'half', 'whole', 'full', 'empty', 'none', 'zero',
  // Common verbs and their forms
  'add', 'adds', 'added', 'adding', 'remove', 'removes', 'removed', 'removing',
  'make', 'makes', 'made', 'making', 'show', 'shows', 'showed', 'showing',
  'get', 'gets', 'got', 'getting', 'set', 'sets', 'setting',
  'use', 'uses', 'used', 'using', 'create', 'creates', 'created', 'creating',
  'update', 'updates', 'updated', 'updating', 'fix', 'fixes', 'fixed', 'fixing',
  'hold', 'holds', 'held', 'holding', 'tell', 'tells', 'told', 'telling',
  'say', 'says', 'said', 'saying', 'ask', 'asks', 'asked', 'asking',
  'speak', 'speaks', 'spoke', 'speaking', 'talk', 'talks', 'talked', 'talking',
  'work', 'works', 'worked', 'working', 'read', 'reads', 'write', 'writes',
  'run', 'runs', 'running', 'ran', 'start', 'starts', 'started', 'starting',
  'stop', 'stops', 'stopped', 'stopping', 'move', 'moves', 'moved', 'moving',
  'take', 'takes', 'took', 'taking', 'give', 'gives', 'gave', 'giving',
  'need', 'needs', 'needed', 'needing', 'want', 'wants', 'wanted', 'wanting',
  'know', 'knows', 'knew', 'knowing', 'think', 'thinks', 'thought', 'thinking',
  'see', 'sees', 'saw', 'seeing', 'look', 'looks', 'looked', 'looking',
  'find', 'finds', 'found', 'finding', 'keep', 'keeps', 'kept', 'keeping',
  'let', 'lets', 'put', 'puts', 'call', 'calls', 'called', 'calling',
  'try', 'tries', 'tried', 'trying', 'leave', 'leaves', 'left', 'leaving',
  'come', 'comes', 'came', 'coming', 'go', 'goes', 'went', 'going',
  'change', 'changes', 'changed', 'changing', 'turn', 'turns', 'turned', 'turning',
  'mean', 'means', 'meant', 'meaning', 'promise', 'promises', 'promised',
  'live', 'lives', 'lived', 'living', 'happen', 'happens', 'happened',
  'carry', 'carries', 'carried', 'carrying', 'pass', 'passes', 'passed', 'passing',
  'follow', 'follows', 'followed', 'following', 'lead', 'leads', 'led', 'leading',
  'open', 'opens', 'opened', 'opening', 'close', 'closes', 'closed', 'closing',
  'allow', 'allows', 'allowed', 'allowing', 'help', 'helps', 'helped', 'helping',
  'fail', 'fails', 'failed', 'failing', 'report', 'reports', 'reported',
  'check', 'checks', 'checked', 'checking', 'test', 'tests', 'tested', 'testing',
  'send', 'sends', 'sent', 'sending', 'return', 'returns', 'returned',
  'build', 'builds', 'built', 'building', 'match', 'matches', 'matched',
  'mark', 'marks', 'marked', 'marking', 'exist', 'exists', 'existed',
  'support', 'supports', 'supported', 'require', 'requires', 'required',
  'provide', 'provides', 'provided', 'include', 'includes', 'included',
  'contain', 'contains', 'contained', 'belong', 'belongs', 'belonged',
  // Modal and auxiliary verbs
  'must', 'should', 'would', 'could', 'might', 'may', 'can', 'will', 'shall',
  'have', 'has', 'had', 'having', 'be', 'is', 'are', 'was', 'were', 'been', 'being',
  'do', 'does', 'did', 'done', 'doing',
  // Adjectives
  'new', 'old', 'current', 'same', 'own', 'other', 'different', 'real', 'actual',
  'good', 'bad', 'right', 'wrong', 'true', 'false', 'valid', 'invalid',
  'high', 'low', 'big', 'small', 'long', 'short', 'large', 'little',
  'able', 'unable', 'possible', 'impossible', 'available', 'unavailable',
  'local', 'remote', 'internal', 'external', 'public', 'private',
  'main', 'base', 'default', 'standard', 'common', 'special', 'specific',
  'visible', 'hidden', 'active', 'inactive', 'ready', 'pending', 'complete',
  // Articles, prepositions, conjunctions
  'the', 'a', 'an', 'this', 'that', 'these', 'those', 'it', 'its',
  'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'as', 'into',
  'through', 'during', 'before', 'after', 'above', 'below', 'between', 'under',
  'out', 'up', 'down', 'off', 'over', 'away', 'back', 'around', 'along',
  'and', 'or', 'but', 'if', 'because', 'until', 'while', 'about', 'against',
  'what', 'which', 'who', 'whom', 'where', 'when', 'why', 'how',
  'all', 'each', 'every', 'both', 'few', 'more', 'most', 'some', 'any',
  'no', 'not', 'only', 'very', 'just', 'also', 'now', 'then', 'here', 'there',
  'so', 'than', 'too', 'yet', 'still', 'already', 'always', 'never', 'ever',
  'even', 'well', 'back', 'again', 'away', 'enough', 'rather', 'quite',
  // Pronouns
  'i', 'me', 'my', 'mine', 'myself', 'you', 'your', 'yours', 'yourself',
  'he', 'him', 'his', 'himself', 'she', 'her', 'hers', 'herself',
  'we', 'us', 'our', 'ours', 'ourselves', 'they', 'them', 'their', 'theirs',
  'nobody', 'somebody', 'anybody', 'everybody', 'someone', 'anyone', 'everyone',
]);

/** Words that start a bigram even where they are stop words. */
const BIGRAM_MODIFIERS = new Set([
  // Adjectives that create domain concepts
  'parallel', 'master', 'main', 'base', 'draft', 'approved', 'delivered', 'released',
  'planning', 'running', 'working', 'blocking', 'blocked', 'pending', 'active',
  'semantic', 'strategic', 'tactical', 'atomic', 'automatic', 'manual', 'visual',
  'merge', 'release', 'review', 'approval', 'delivery', 'dispatch', 'reconcile',
  'identity', 'economics', 'model', 'gates', 'rules', 'drift', 'queue', 'truth',
]);

/** Words a story slug contributes no keyword for. */
const SLUG_STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
  'what', 'which', 'who', 'where', 'when', 'why', 'how',
  'this', 'that', 'these', 'those', 'it', 'its',
  'and', 'or', 'but', 'if', 'then', 'else',
  'not', 'no', 'yes', 'all', 'any', 'some',
  'for', 'with', 'from', 'into', 'about',
  'already', 'asks', 'knows', 'holds', 'matters', 'blank',
]);

/** Terms never returned as a topic. */
const NOISE_TERMS = new Set([
  // Numeric words
  'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand',
  'sixty-seven', 'twenty-four', 'thirty-two',
  // Overly generic compound terms
  'first-class', 'long-term', 'short-term', 'real-time', 'high-level', 'low-level',
  'long-horizon', 'next-step', 'last-step',
]);

/** One topic: a term, and the stories and tickets whose text holds it. */
export interface TopicEntry {
  topic: string;
  /** Equal to `count`. */
  score: number;
  /** The number of stories plus the number of tickets that hold the term. */
  count: number;
  /** The slugs of the stories that hold the term. */
  storySlugs: string[];
  /** The tracker keys of the tickets that hold the term. */
  ticketKeys: string[];
}

/** One story as the topic set reads it. */
export interface TopicStory {
  slug: string;
  title: string;
  planTitles: string[];
  /** The story's body text: its whole objective and its design section. */
  content?: string;
}

/** One ticket as the topic set reads it: its tracker key and its title. */
export interface TopicTicket {
  /** The tracker's own key, e.g. `IssueIndexRow.number`. */
  number: string;
  title: string;
}

/** What {@link storyTopicInput} reads from one story card. */
export interface StoryTopicFacts {
  slug: string;
  /** The story's title; `''` reads as the slug with spaces. */
  title: string;
  /** The plans that name the story; a plan's `''` title reads as its slug with spaces. */
  plans: readonly { slug: string; title?: string }[];
  /** The whole `## Objective` section, as `storyRecordOf` returns it in `objectiveText`. */
  objectiveText: string;
  /** The whole `## Design` section. */
  design: string;
}

/**
 * One story as the topic set's input.
 *
 * @param story - the story's slug, title, plans, whole objective and design section.
 * @returns the topic story, its `content` the objective and the design section joined by a blank line.
 */
export const storyTopicInput = (story: StoryTopicFacts): TopicStory => ({
  slug: story.slug,
  title: story.title || story.slug.replace(/-/g, ' '),
  planTitles: story.plans.map((p) => p.title || p.slug.replace(/-/g, ' ')),
  content: [story.objectiveText, story.design].filter(Boolean).join('\n\n'),
});

/** The hyphenated compounds in `text` with at least one part longer than two characters that is no stop word. */
const compoundsOf = (text: string): string[] =>
  (text.toLowerCase().match(/[a-z]+-[a-z]+(?:-[a-z]+)*/g) || []).filter((match) =>
    match.split('-').some((p) => p.length > 2 && !STOP_WORDS.has(p)),
  );

/** The adjacent word pairs in `text` that start with a modifier or hold two non-stop words. */
const bigramsOf = (text: string): string[] => {
  const bigrams: string[] = [];
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
  for (let i = 0; i < words.length - 1; i++) {
    const first = words[i]!;
    const second = words[i + 1]!;
    if (STOP_WORDS.has(first) && !BIGRAM_MODIFIERS.has(first)) continue;
    if (STOP_WORDS.has(second)) continue;
    if (BIGRAM_MODIFIERS.has(first) || (!STOP_WORDS.has(first) && !STOP_WORDS.has(second))) {
      bigrams.push(`${first} ${second}`);
    }
  }
  return bigrams;
};

/** A slug's keywords: its first three meaningful words joined by hyphens, then each meaningful word. */
const keywordsFromSlug = (slug: string): string[] => {
  const cleaned = slug
    .replace(/^(plot-|the-|a-|an-|setup-)/, '')
    .replace(/(-v\d+|-wip|-draft)$/, '');
  const words = cleaned.split('-').filter((w) => w.length > 2 && !SLUG_STOP_WORDS.has(w));
  if (words.length === 0) return [];
  return [words.slice(0, 3).join('-'), ...words];
};

/** The terms one story contributes: slug keywords, plan-title compounds, bigrams of title and plan titles, and compounds and bigrams of its content. */
const termsFromStory = (story: TopicStory): Set<string> =>
  new Set([
    ...keywordsFromSlug(story.slug),
    ...story.planTitles.flatMap(compoundsOf),
    ...bigramsOf(story.title),
    ...story.planTitles.flatMap(bigramsOf),
    ...(story.content ? compoundsOf(story.content) : []),
    ...(story.content ? bigramsOf(story.content) : []),
  ]);

/** The terms one ticket contributes: the compounds and bigrams of its title. */
const termsFromTicket = (ticket: TopicTicket): Set<string> =>
  new Set([...compoundsOf(ticket.title), ...bigramsOf(ticket.title)]);

/** Adds `key` to the set `term` maps to. */
const index = (map: Map<string, Set<string>>, term: string, key: string): void => {
  const keys = map.get(term) ?? new Set<string>();
  keys.add(key);
  map.set(term, keys);
};

/**
 * The topic set of the Discovery tag cloud: the terms that stories and tickets share.
 *
 * A topic's `count` sums the stories and the tickets that hold it. A term that
 * every story and every ticket holds, and a noise term, is never a topic. Where
 * at least `maxTopics / 2` topics have a count of 2 or more, the result holds
 * only those; otherwise it holds them all and fills up with count-1 topics,
 * hyphenated terms first, then by name.
 *
 * @param stories - the stories.
 * @param tickets - the tickets; `[]` builds the set from stories alone.
 * @param maxTopics - the most topics returned.
 * @returns the topics by count, highest first, then by name; `[]` where there are no stories and no tickets.
 */
export const topicSet = (
  stories: readonly TopicStory[],
  tickets: readonly TopicTicket[] = [],
  maxTopics = 12,
): TopicEntry[] => {
  if (stories.length === 0 && tickets.length === 0) return [];
  const topicToStories = new Map<string, Set<string>>();
  const topicToTickets = new Map<string, Set<string>>();
  for (const story of stories) for (const term of termsFromStory(story)) index(topicToStories, term, story.slug);
  for (const ticket of tickets) for (const term of termsFromTicket(ticket)) index(topicToTickets, term, ticket.number);

  const allTerms = new Set([...topicToStories.keys(), ...topicToTickets.keys()]);
  const totalRows = stories.length + tickets.length;
  const allTopics = Array.from(allTerms)
    .map((topic) => {
      const storySlugs = Array.from(topicToStories.get(topic) ?? []);
      const ticketKeys = Array.from(topicToTickets.get(topic) ?? []);
      const count = storySlugs.length + ticketKeys.length;
      return { topic, score: count, count, storySlugs, ticketKeys };
    })
    .filter((t) => !NOISE_TERMS.has(t.topic) && t.count < totalRows)
    .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic));

  const multiRow = allTopics.filter((t) => t.count >= 2);
  if (multiRow.length >= maxTopics / 2) return multiRow.slice(0, maxTopics);
  const singleRow = allTopics
    .filter((t) => t.count === 1)
    .sort((a, b) => {
      const aCompound = a.topic.includes('-') ? 1 : 0;
      const bCompound = b.topic.includes('-') ? 1 : 0;
      return bCompound - aCompound || a.topic.localeCompare(b.topic);
    });
  return [...multiRow, ...singleRow].slice(0, maxTopics);
};
