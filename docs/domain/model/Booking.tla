------------------------------ MODULE Booking ------------------------------
(***************************************************************************)
(* How a lifecycle command books its write on the default branch.          *)
(*                                                                         *)
(* One plan.  `origin` is the plan as the default branch on the remote     *)
(* holds it: its State, the slices it names, whether its Spec section is   *)
(* written, and a tip that counts the commits.  Each runner is one run of  *)
(* a command (approve, needs-design, deliver) from a checkout of its own,  *)
(* and a checkout can be behind origin.  A run has three steps that other  *)
(* writers can come between:                                               *)
(*                                                                         *)
(*   Decide   judge the plan from the checkout's copy (and, for a          *)
(*            delivery, ask the host whether each slice merged)            *)
(*   Cut      fetch, cut the booking branch at origin's tip, write the     *)
(*            change onto the plan text found there                        *)
(*   Push     push the booking branch; git refuses it when origin moved    *)
(*            since the cut, and the run cuts again (the ladder)           *)
(*                                                                         *)
(* Besides the runs, a person lands a plan edit (one more slice, or the    *)
(* Spec section), and pull requests merge on the host.                     *)
(*                                                                         *)
(* Left out: undeliver, supersede and release (the phases after Delivered  *)
(* and the way back), a plan edit after the delivery, the plan PR that an  *)
(* approval merges and the readings an approval takes besides the phase,   *)
(* more than one plan, the index links (they are in the same commit as     *)
(* the State), and what each run does after its push (CrashRerun.tla).     *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Runners,
    Slices,
    Start,          \* the states the plan can be in at the beginning: a subset of Draft, Design, Approved
    MaxEdits,       \* bound: plan edits
    MaxAttempts,    \* bound: pushes one run tries (the ladder has 5)
    DeliverCheck,   \* which plan text the "every slice merged" check reads:
                    \*   "checkout"  the caller's checkout, once, before the cut (the code)
                    \*   "booking"   also the text the delivery is written onto, at every cut
    DesignWrite,    \* how needs-design writes at the cut:
                    \*   "replay"    the writes decided from the checkout, onto whatever origin holds (the code)
                    \*   "redecide"  decided again from the text it writes onto: only a Draft plan, only an empty Spec
    ApproveWrite,   \* the same for approve's State write: "redecide" (the code) | "replay"
    UnknownReads,   \* a host that did not answer for a slice: "refuse" (the code) | "merged"
    PushRule,       \* "plain" (the code: git refuses a push that is not a fast-forward) | "force"
    LockSpans,      \* TRUE: the runs share one push lock; a push needs it, and a retry holds it from its fetch to
                    \*       its push (the code, for runs in one clone).  FALSE: no shared lock (runs in two clones)
    OneAtATime      \* TRUE: a run starts, and a plan edit lands, only when no run is under way.  It is not a rule of
                    \*       Plot: it shows which failures need nothing to happen during a run.  FALSE: free interleaving

ASSUME DeliverCheck \in {"checkout", "booking"}
ASSUME DesignWrite \in {"replay", "redecide"}
ASSUME ApproveWrite \in {"replay", "redecide"}
ASSUME UnknownReads \in {"refuse", "merged"}
ASSUME PushRule \in {"plain", "force"}
ASSUME LockSpans \in BOOLEAN /\ OneAtATime \in BOOLEAN
ASSUME MaxEdits \in Nat /\ MaxAttempts \in Nat \ {0}
ASSUME Start # {} /\ Start \subseteq {"draft", "design", "approved"}

VARIABLES
    origin,     \* the plan on the default branch: [phase, slices, spec, tip]
    merged,     \* the slices whose pull request merged on the host (it only grows)
    edits,      \* plan edits so far
    lock,       \* the runner that holds the push lock, or NoOne
    copy,       \* [Runners -> the plan as that runner's checkout holds it]
    cmd,        \* [Runners -> "none" | "approve" | "design" | "deliver"]
    pc,         \* [Runners -> "idle" | "decided" | "cut" | "done" | "refused" | "gave-up"]
    attempt,    \* [Runners -> the push the run is at]
    baseTip,    \* [Runners -> origin's tip at the run's last cut]
    next,       \* [Runners -> the plan the run will push, or Nothing]
    fill,       \* [Runners -> the run decided to put the placeholder into the Spec section]
    \* ghosts: no step reads them
    stale,      \* runners that decided on a copy that origin had already left behind
    rejected,   \* runners that had a push refused
    cutRefused  \* runners whose write was refused at the cut, after the decision had passed

vars == <<origin, merged, edits, lock, copy, cmd, pc, attempt, baseTip, next, fill, stale, rejected, cutRefused>>

Phases  == {"draft", "design", "approved", "delivered"}
Plan    == [phase : Phases, slices : SUBSET Slices, spec : BOOLEAN]
Nothing == [phase |-> "nothing"]
NoOne   == "no-one"
PlanOf(o) == [phase |-> o.phase, slices |-> o.slices, spec |-> o.spec]

\* The moves a plan may make in this model: transitions/plan.ts without undeliver, supersede and release.
Legal == {<<"draft", "design">>, <<"draft", "approved">>, <<"design", "approved">>, <<"approved", "delivered">>}

Init ==
    /\ origin \in [phase : Start, slices : SUBSET Slices, spec : {FALSE}, tip : {0}]
    /\ merged = {}
    /\ edits = 0
    /\ lock = NoOne
    /\ copy = [r \in Runners |-> PlanOf(origin)]
    /\ cmd = [r \in Runners |-> "none"]
    /\ pc = [r \in Runners |-> "idle"]
    /\ attempt = [r \in Runners |-> 0]
    /\ baseTip = [r \in Runners |-> 0]
    /\ next = [r \in Runners |-> Nothing]
    /\ fill = [r \in Runners |-> FALSE]
    /\ stale = {} /\ rejected = {} /\ cutRefused = {}

runVars == <<lock, copy, cmd, pc, attempt, baseTip, next, fill, stale, rejected, cutRefused>>

----------------------------------------------------------------------------
(* The world around the runs.  A plan edit reaches the default branch through the host; it takes no lock. *)

UnderWay(r) == pc[r] \in {"decided", "cut"}
\* Under OneAtATime nothing happens to the plan while a run is under way: no second run, no plan edit.
Quiet == OneAtATime => \A q \in Runners : ~UnderWay(q)

\* A plan edit lands that names one more slice.
AddSlice(s) ==
    /\ edits < MaxEdits /\ Quiet
    /\ origin.phase # "delivered"
    /\ s \notin origin.slices
    /\ origin' = [origin EXCEPT !.slices = @ \cup {s}, !.tip = @ + 1]
    /\ edits' = edits + 1
    /\ UNCHANGED <<merged, runVars>>

\* A plan edit lands that writes the Spec section.
WriteSpec ==
    /\ edits < MaxEdits /\ Quiet
    /\ origin.phase # "delivered"
    /\ ~origin.spec
    /\ origin' = [origin EXCEPT !.spec = TRUE, !.tip = @ + 1]
    /\ edits' = edits + 1
    /\ UNCHANGED <<merged, runVars>>

\* A slice's pull request merges on the host.
Merge(s) ==
    /\ s \notin merged
    /\ merged' = merged \cup {s}
    /\ UNCHANGED <<origin, edits, runVars>>

\* A runner that has not started brings its checkout up to date.
Pull(r) ==
    /\ pc[r] = "idle"
    /\ copy[r] # PlanOf(origin)
    /\ copy' = [copy EXCEPT ![r] = PlanOf(origin)]
    /\ UNCHANGED <<origin, merged, edits, lock, cmd, pc, attempt, baseTip, next, fill, stale, rejected, cutRefused>>

----------------------------------------------------------------------------
(* The host's answer about a set of slices.  `silent` are the slices it gives no answer for in this call. *)

AllMerged(slices, silent) ==
    IF UnknownReads = "refuse"
      THEN slices \cap silent = {} /\ slices \subseteq merged      \* cannot-tell, branches-unmerged
      ELSE (slices \ silent) \subseteq merged

----------------------------------------------------------------------------
(* A run *)

\* Step 1: the command judges the plan from the checkout.
Decide(r, c, silent) ==
    /\ pc[r] = "idle"
    /\ Quiet
    /\ LET p == copy[r]
           ok == CASE c = "approve" -> p.phase \in {"draft", "design", "approved"}
                   [] c = "design"  -> p.phase = "draft"
                   [] c = "deliver" -> p.phase \in {"approved", "delivered"} /\ AllMerged(p.slices, silent)
       IN /\ cmd' = [cmd EXCEPT ![r] = c]
          /\ pc' = [pc EXCEPT ![r] = IF ok THEN "decided" ELSE "refused"]
          /\ attempt' = [attempt EXCEPT ![r] = 1]
          /\ fill' = [fill EXCEPT ![r] = c = "design" /\ ~p.spec]     \* an empty Spec gets the placeholder
          /\ stale' = IF ok /\ p # PlanOf(origin) THEN stale \cup {r} ELSE stale
    /\ UNCHANGED <<origin, merged, edits, lock, copy, baseTip, next, rejected, cutRefused>>

\* What the command writes onto the plan `o` that the booking branch holds: a phase, "nothing" or "refuse".
WriteOnto(r, o, silent) ==
    CASE cmd[r] = "approve" ->
           IF ApproveWrite = "replay" THEN (IF o.phase = "approved" THEN "nothing" ELSE "approved")
           ELSE IF o.phase \in {"draft", "design"} THEN "approved"
           ELSE IF o.phase = "approved" THEN "nothing" ELSE "refuse"
      [] cmd[r] = "design" ->
           IF DesignWrite = "replay" THEN (IF o.phase = "design" THEN "nothing" ELSE "design")
           ELSE IF o.phase = "draft" THEN "design"
           ELSE IF o.phase = "design" THEN "nothing" ELSE "refuse"
      [] cmd[r] = "deliver" ->
           IF o.phase = "delivered" THEN "nothing"
           ELSE IF o.phase # "approved" THEN "refuse"
           ELSE IF DeliverCheck = "booking" /\ ~AllMerged(o.slices, silent) THEN "refuse"
           ELSE "delivered"

\* The Spec section after the write: a replayed needs-design puts the placeholder over whatever is there.
SpecAfter(r, o) ==
    IF cmd[r] = "design" /\ DesignWrite = "replay" /\ fill[r] THEN FALSE ELSE o.spec

\* Step 2: fetch, cut the booking branch at origin's tip, write.  The first cut is taken before the push lock;
\* a retry takes the lock first and keeps it until its push.
Cut(r, silent) ==
    /\ pc[r] = "decided"
    /\ LET locked == LockSpans /\ attempt[r] > 1
           w == WriteOnto(r, origin, silent)
       IN /\ locked => lock = NoOne
          /\ baseTip' = [baseTip EXCEPT ![r] = origin.tip]
          /\ next' = [next EXCEPT ![r] = IF w \in {"nothing", "refuse"} THEN Nothing
                                         ELSE [phase |-> w, slices |-> origin.slices, spec |-> SpecAfter(r, origin)]]
          /\ cutRefused' = IF w = "refuse" THEN cutRefused \cup {r} ELSE cutRefused
          /\ pc' = [pc EXCEPT ![r] = CASE w = "nothing" -> "done" [] w = "refuse" -> "refused" [] OTHER -> "cut"]
          /\ lock' = IF locked /\ w \notin {"nothing", "refuse"} THEN r ELSE lock
    /\ UNCHANGED <<origin, merged, edits, copy, cmd, attempt, fill, stale, rejected>>

\* Step 3: commit and push, under the lock where one is shared.  Git takes the push when origin has not moved
\* since the cut.
Push(r) ==
    /\ pc[r] = "cut"
    /\ LockSpans => lock \in {NoOne, r}
    /\ lock' = IF lock = r THEN NoOne ELSE lock
    /\ IF PushRule = "force" \/ origin.tip = baseTip[r]
         THEN /\ origin' = [phase |-> next[r].phase, slices |-> next[r].slices, spec |-> next[r].spec, tip |-> origin.tip + 1]
              /\ pc' = [pc EXCEPT ![r] = "done"]
              /\ UNCHANGED <<attempt, rejected>>
         ELSE /\ rejected' = rejected \cup {r}
              /\ IF attempt[r] < MaxAttempts
                   THEN pc' = [pc EXCEPT ![r] = "decided"] /\ attempt' = [attempt EXCEPT ![r] = @ + 1]
                   ELSE pc' = [pc EXCEPT ![r] = "gave-up"] /\ UNCHANGED attempt
              /\ UNCHANGED origin
    /\ UNCHANGED <<merged, edits, copy, cmd, baseTip, next, fill, stale, cutRefused>>

Next ==
    \/ WriteSpec
    \/ \E s \in Slices : AddSlice(s) \/ Merge(s)
    \/ \E r \in Runners :
         \/ Pull(r)
         \/ Push(r)
         \/ \E silent \in SUBSET Slices :
              \/ Cut(r, silent)
              \/ \E c \in {"approve", "design", "deliver"} : Decide(r, c, silent)

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* What must always hold *)

TypeOK ==
    /\ origin \in [phase : Phases, slices : SUBSET Slices, spec : BOOLEAN, tip : Nat]
    /\ merged \subseteq Slices
    /\ edits \in 0..MaxEdits
    /\ lock \in Runners \cup {NoOne}
    /\ copy \in [Runners -> Plan]
    /\ cmd \in [Runners -> {"none", "approve", "design", "deliver"}]
    /\ pc \in [Runners -> {"idle", "decided", "cut", "done", "refused", "gave-up"}]
    /\ attempt \in [Runners -> 0..MaxAttempts]
    /\ baseTip \in [Runners -> Nat]
    /\ next \in [Runners -> Plan \cup {Nothing}]
    /\ fill \in [Runners -> BOOLEAN]
    /\ stale \subseteq Runners /\ rejected \subseteq Runners /\ cutRefused \subseteq Runners

\* A plan's State on the default branch only ever makes a move the lifecycle allows.
LegalMoves == [][origin'.phase # origin.phase => <<origin.phase, origin'.phase>> \in Legal]_vars

\* A plan that is Delivered on the default branch names no slice whose pull request has not merged.
DeliveredMeansMerged == origin.phase = "delivered" => origin.slices \subseteq merged

\* What a plan edit put on the default branch stays there: a slice stays named, a written Spec stays written.
NoLostEdit == [][origin.slices \subseteq origin'.slices /\ (origin.spec => origin'.spec)]_vars

----------------------------------------------------------------------------
(* "This never happens": each must be VIOLATED, to show the model reaches the case *)

NeverDelivered     == origin.phase # "delivered"
NeverStaleDecision == stale = {}
NeverRejectedPush  == rejected = {}
NeverCutRefusal    == cutRefused = {}
NeverGaveUp        == \A r \in Runners : pc[r] # "gave-up"
NeverLateSlice     == ~(\E r \in Runners : cmd[r] = "deliver" /\ pc[r] = "cut" /\ origin.slices # next[r].slices)
NeverWaitsForLock  == ~(\E r \in Runners : pc[r] = "cut" /\ lock \notin {NoOne, r})
\* two runs under way at once, one of them a delivery
NeverDeliveryRace  == ~(\E r, q \in Runners : r # q /\ cmd[r] = "deliver" /\ UnderWay(r) /\ UnderWay(q))
=============================================================================
