import { readAgentSettings, type BuildBoardOptions } from '../board.ts';
import { agentSessionAvailability } from '@plot-pm/domain/rules/adoption';
import { deliveryReadings } from '../delivery-readings.ts';
import { discoveryLanes } from '../discovery-lanes.ts';
import { serverInfo } from '../server-info.ts';
import { boardQueryFor, type Estate } from '../estate.ts';
import { loopbackAvailability } from '../http.ts';
import { approveAvailability } from '../approve.ts';
import { ideaAvailability } from '../idea.ts';
import { interrogateAvailability } from '../interrogate.ts';
import { deliverAvailability } from '../deliver.ts';
import { implementAvailability } from '../implement.ts';
import { storyAvailability } from '../story.ts';
import { boardState } from './board-state.ts';
import { columnsWithAvailability } from '../plan-facts.ts';
import { storiesWithAvailability } from '../story-facts.ts';

/**
 * The availability of the four actions that start an agent session — Create
 * plan, Start work, Create story and Interrogate — each disabled where the
 * agent settings record an install that no longer exists.
 *
 * @param opts the board options
 * @param host the interface the server bound to (`HOST`)
 * @returns each action's availability, from its own rule and then {@link agentSessionAvailability}
 */
export const agentSessionActions = async (opts: BuildBoardOptions, host: string) => {
  const reading = await readAgentSettings(opts);
  return {
    idea: agentSessionAvailability(ideaAvailability(host), reading),
    implement: agentSessionAvailability(implementAvailability(host), reading),
    story: agentSessionAvailability(storyAvailability(host), reading),
    interrogate: agentSessionAvailability(await interrogateAvailability(host, opts), reading),
  };
};

/**
 * The `/api/board` payload: the estate's board plus the facts only this server
 * knows. Returns a value, so a test calls it without a server.
 *
 * @param opts the board options
 * @param estate where the board reads the estate from
 * @param host the interface the server bound to (`HOST`)
 * @param port the port the server bound
 * @param archived whether the Discovery tab asked for archived rows
 */
export const boardAnswer = async (
  opts: BuildBoardOptions,
  estate: Estate,
  host: string,
  port: number,
  archived: boolean,
) => {
  // Whether Start work will act is a fact about this SERVER's binding, not
  // about any plan, so it is attached here — where the binding is known —
  // rather than threaded through the plan walker. `server` rides along for
  // the same reason and needs the same fact: how to start this board again
  // and where it listens, carried on the last successful poll so the page
  // still holds it once nothing is answering.
  // PARSE, CALL, ENRICH, SERIALISE — and the estate reading is all in the
  // call. `boardState` is the controller: it answers *what is on the
  // board*, and it does so with no `host`, no port and no request, which
  // is what lets the master agent ask the same question.
  //
  // WHAT STAYS HERE IS WHAT ONLY THIS CALLER KNOWS. `server` is transport
  // knowledge — which port did this process bind, and how would you start
  // it again — and the capability flags below are the same kind of fact
  // wearing a lifecycle name: every one of them answers *did this request
  // come from this machine?*, which is meaningless to a caller that never
  // made a request. A controller returning them would have to invent a
  // binding for the master agent, so they enrich rather than descend.
  //
  // They stay TEN separate fields rather than one. Today every flag gives
  // the same answer; one flag serving several capabilities is precisely
  // how they diverge when a later change makes only one of them local.
  // The issue cache `discoveryLanes` reads, asked once. Its open and closed
  // rows reach the topic set through the query; null where no cache exists, and
  // the topic set then reads the stories alone.
  const delivery = deliveryReadings();
  const ticketData = await delivery.ticketLaneData(opts);
  const tickets = ticketData === null ? [] : [...ticketData.open, ...ticketData.closed].map((t) => ({ number: t.number, title: t.title }));
  const built = await boardState({ ...boardQueryFor(opts, estate), tickets });
  const dispatch = loopbackAvailability(host);
  const approve = approveAvailability(host);
  const { idea, implement, story, interrogate } = await agentSessionActions(opts, host);
  const deliver = deliverAvailability(host);
  const actions = delivery.availability(host);
  const stories = storiesWithAvailability(built.stories, idea);
  const archivedStories = storiesWithAvailability(built.archivedStories, idea);
  return {
    ...built,
    // Which card actions this server runs, from the same answers the capability
    // fields below carry: a card's facts are built with no binding in scope.
    columns: columnsWithAvailability(built.columns, { dispatch, approve, interrogate, deliver }),
    // *Add plan* on a story needs what *Create plan* on a ticket needs.
    stories,
    archivedStories,
    // The fleet's own cache, not `built.planSource`: the ref and its age
    // come from the same read. Absent on a board with no fleet.
    planRefAgeSeconds: delivery.planRefAgeSeconds(opts),
    dispatch,
    server: await serverInfo(opts, port),
    approve,
    continue: actions.continue,
    restart: actions.restart,
    idea,
    interrogate,
    reslice: actions.reslice,
    deliver,
    implement,
    drop: actions.drop,
    story,
    unattended: process.env.PLOT_UNATTENDED === '1',
    // D7's Discovery lanes. `archived` reflects the TAB'S own toggle, read
    // off this request's query string — not `?released=1`, which Planning
    // owns. Computed here rather than inside `boardState`: the ticket cache
    // is the fleet's, read through `deliveryReadings`.
    ...(await discoveryLanes(opts, { stories, archivedStories }, archived, ticketData, {
      ticketStories: built.ticketStories,
      available: { 'create-plan': idea.available, 'create-story': story.available },
    })),
  };
};
