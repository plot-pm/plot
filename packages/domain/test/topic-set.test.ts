import { describe, it, expect } from 'vitest';

import { storyTopicInput, topicSet, type TopicStory, type TopicTicket } from '../src/rules/topic-set.ts';
import { storyRecordOf } from '../src/rules/story-record.ts';

const story = (overrides: Partial<TopicStory>): TopicStory => ({
  slug: 'a-story',
  title: 'a story',
  planTitles: [],
  ...overrides,
});

const ticket = (overrides: Partial<TopicTicket>): TopicTicket => ({
  number: '1',
  title: 'a ticket',
  ...overrides,
});

describe('topicSet with tickets', () => {
  it('surfaces a topic matched only by tickets, with empty storySlugs', () => {
    const stories = [story({ slug: 'alpha-story', title: 'the alpha story' })];
    const tickets = [ticket({ number: '42', title: 'merge-queue breaks on retry' })];

    const topics = topicSet(stories, tickets, 20);
    const found = topics.find((t) => t.topic === 'merge-queue');

    expect(found).toBeDefined();
    expect(found?.storySlugs).toEqual([]);
    expect(found?.ticketKeys).toEqual(['42']);
  });

  it('excludes a term in every story AND every ticket, keeps one in every story but only some tickets', () => {
    const stories = [
      story({ slug: 'one', title: 'merge queue one' }),
      story({ slug: 'two', title: 'merge queue two' }),
    ];
    const tickets = [
      ticket({ number: '1', title: 'merge queue fails' }),
      ticket({ number: '2', title: 'merge queue flakes' }),
      ticket({ number: '3', title: 'unrelated dispatch wave issue' }),
    ];

    const topics = topicSet(stories, tickets, 20);

    // present in every story (2/2) and in 2 of 3 tickets is not the same as
    // present in every ROW: 2 stories + 2 of 3 tickets = 4 of 5.
    const mergeQueue = topics.find((t) => t.topic === 'merge queue');
    expect(mergeQueue).toBeDefined();
    expect(mergeQueue?.count).toBe(4);
  });

  it('drops a term present in every story and every ticket', () => {
    const stories = [
      story({ slug: 'one', title: 'universal term one' }),
      story({ slug: 'two', title: 'universal term two' }),
    ];
    const tickets = [
      ticket({ number: '1', title: 'universal term alpha' }),
      ticket({ number: '2', title: 'universal term beta' }),
    ];

    const topics = topicSet(stories, tickets, 20);
    expect(topics.find((t) => t.topic === 'universal term')).toBeUndefined();
  });

  it('sums story and ticket matches into one count', () => {
    const stories = [
      story({ slug: 'one', title: 'shared topic one' }),
      story({ slug: 'two', title: 'shared topic two' }),
      story({ slug: 'three', title: 'no match here' }),
    ];
    const tickets = [
      ticket({ number: '1', title: 'shared topic ticket' }),
      ticket({ number: '2', title: 'no match either' }),
    ];

    const topics = topicSet(stories, tickets, 20);
    const found = topics.find((t) => t.topic === 'shared topic');

    expect(found).toBeDefined();
    expect(found?.count).toBe(3);
    expect(found?.storySlugs.sort()).toEqual(['one', 'two']);
    expect(found?.ticketKeys).toEqual(['1']);
  });

  it('reads terms from story content independently of title, slug, and plan titles', () => {
    const stories = [
      story({
        slug: 'alpha',
        title: 'alpha story',
        planTitles: ['alpha plan'],
        content: 'this story is about body-only-term in its design notes',
      }),
      story({
        slug: 'beta',
        title: 'beta story',
        planTitles: ['beta plan'],
        content: 'another mention of body-only-term here too',
      }),
      // A third, unrelated story so the term is not present in EVERY story —
      // otherwise the "every row" exclusion (correctly) drops it as noise.
      story({ slug: 'gamma', title: 'gamma story', planTitles: ['gamma plan'] }),
    ];

    const topics = topicSet(stories, [], 20);
    const found = topics.find((t) => t.topic === 'body-only-term');

    expect(found).toBeDefined();
    expect(found?.storySlugs.sort()).toEqual(['alpha', 'beta']);
  });

  it('returns [] for no stories and no tickets', () => {
    expect(topicSet([], [])).toEqual([]);
  });
});

describe('topicSet over a story record', () => {
  it('finds a term that sits after character 200 of the objective', () => {
    const lead = 'x'.repeat(240);
    const objective = `${lead} late-only-term closes it.`;
    expect(objective.length).toBeGreaterThan(200);
    const record = (slug: string) =>
      storyRecordOf(`---\ntitle: ${slug}\n---\n\n## Objective\n\n${slug === 'gamma' ? 'nothing here' : objective}\n`, slug, `docs/stories/${slug}/STORY-${slug}.md`, [], 'jira');
    const stories = ['alpha', 'beta', 'gamma'].map((slug) => {
      const r = record(slug);
      expect(r.objective).not.toContain('late-only-term');
      return storyTopicInput({ slug: r.slug, title: r.title, plans: [], objectiveText: r.objectiveText, design: r.design });
    });

    const found = topicSet(stories, [], 20).find((t) => t.topic === 'late-only-term');

    expect(found?.storySlugs.sort()).toEqual(['alpha', 'beta']);
  });
});

describe('topicSet bounds', () => {
  it('excludes a topic that every story and every ticket holds', () => {
    const stories = [story({ slug: 'one', planTitles: ['merge-queue one'] }), story({ slug: 'two', planTitles: ['merge-queue two'] })];
    const tickets = [ticket({ number: '1', title: 'merge-queue three' })];
    expect(topicSet(stories, tickets, 20).find((t) => t.topic === 'merge-queue')).toBeUndefined();
  });

  it('returns at most maxTopics topics', () => {
    const stories = Array.from({ length: 8 }, (_, i) =>
      story({ slug: `story-${i}`, title: `alpha beta gamma delta epsilon zeta eta theta iota kappa ${i}` }),
    );
    stories.push(story({ slug: 'other', title: 'nothing shared' }));
    expect(topicSet(stories, [], 20).length).toBeGreaterThan(3);
    expect(topicSet(stories, [], 3)).toHaveLength(3);
  });

  it('takes no term from a slug whose every word is short or a slug stop word', () => {
    const topics = topicSet([story({ slug: 'a-b-c', title: 'x' }), story({ slug: 'release-notes', title: 'y' })], [], 20);
    expect(topics.map((t) => t.topic)).not.toContain('');
    expect(topics.flatMap((t) => t.storySlugs)).not.toContain('a-b-c');
  });

  it('returns [] for empty input', () => {
    expect(topicSet([], [], 12)).toEqual([]);
  });
});

describe('storyTopicInput', () => {
  it('joins the whole objective and the design section, and names an untitled story and plan by slug', () => {
    expect(
      storyTopicInput({ slug: 'my-story', title: '', plans: [{ slug: 'a-plan', title: '' }, { slug: 'b', title: 'B plan' }], objectiveText: 'obj', design: 'des' }),
    ).toEqual({ slug: 'my-story', title: 'my story', planTitles: ['a plan', 'B plan'], content: 'obj\n\ndes' });
  });
});
