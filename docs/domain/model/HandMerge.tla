----------------------------- MODULE HandMerge -----------------------------
(***************************************************************************)
(* A person merges one pull request by hand: `plot-ask.mjs merge <pr>      *)
(* <sha>` (handMergeAt in packages/domain/src/workflows/hand-merge.ts).    *)
(*                                                                         *)
(* The pull request has a head that moves when someone pushes.  A head     *)
(* "passed" when its checks are green and its plot/review status is        *)
(* success; both are written per commit.  A person can put a hold on the   *)
(* pull request and lift it, and the default branch can turn red and       *)
(* green.  All of that goes on while a merge run is between its steps:     *)
(*                                                                         *)
(*   Start    the person names the head they looked at                     *)
(*   Read     one round of reads (pull request, hold record, default       *)
(*            branch) and the decision                                     *)
(*   Reread   the head, once more                                          *)
(*   the merge call, in one step where the host compares the head itself   *)
(*            (GitHub), in two where the script compares and then merges   *)
(*            (Bitbucket)                                                  *)
(*                                                                         *)
(* Left out: the refusals that need no second actor (an unattended         *)
(* caller, a release pull request, a foreign review writer), a check that  *)
(* turns from green to failing on the same commit, a hold file that does   *)
(* not read, and the release approval that calls this workflow.            *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Runs,           \* merge runs (two people, or one person twice)
    MaxHead,        \* bound: heads the pull request can have
    Pin,            \* how the merge call is tied to the head the run checked:
                    \*   "atomic"  the host merges only that head (the code on GitHub: PUT .../merge with sha)
                    \*   "reread"  the script reads the head, compares, then merges with no condition (the code on Bitbucket)
                    \*   "none"    no comparison in the merge call
    HoldRead,       \* when a run looks at the person's hold:
                    \*   "once"    in the first round of reads (the code)
                    \*   "twice"   also together with the second read of the head
                    \*   "host"    the host itself refuses to merge a held pull request
                    \*   "never"
    ReviewBound     \* TRUE: the checks and the review must be on the head (the code).  FALSE: on any head

ASSUME Pin \in {"atomic", "reread", "none"}
ASSUME HoldRead \in {"once", "twice", "host", "never"}
ASSUME ReviewBound \in BOOLEAN
ASSUME MaxHead \in Nat \ {0}

VARIABLES
    \* the host
    pr,         \* "open" | "merged"
    head,       \* the head of the pull request
    passed,     \* the heads whose checks are green and whose review is success
    mainRed,    \* the default branch head is red
    \* the person's hold record (.plot/state/pr-hold/<pr>.json)
    held,
    \* the runs
    pc,         \* [Runs -> "idle" | "started" | "decided" | "pinned" | "viewed" | "merged" | a refusal]
    named,      \* [Runs -> the head the person named, 0 before the start]
    \* ghosts, written by the step that merges
    mergedHead, \* the head that was merged, 0 while open
    mergedBy,   \* the run that merged it
    sawHold,    \* [Runs -> the hold as that run's first round of reads found it]
    heldAtMerge,\* the hold record at the moment of the merge
    redAtMerge  \* the default branch at the moment of the merge

vars == <<pr, head, passed, mainRed, held, pc, named, mergedHead, mergedBy, sawHold, heldAtMerge, redAtMerge>>

Heads == 1..MaxHead
Refusals == {"head-moved", "head-moved-at-host","person-hold", "not-passed", "default-branch-red", "pr-not-open", "host-refused"}
NoRun == "none"

Init ==
    /\ pr = "open" /\ head = 1 /\ passed = {} /\ mainRed = FALSE /\ held = FALSE
    /\ pc = [r \in Runs |-> "idle"]
    /\ named = [r \in Runs |-> 0]
    /\ mergedHead = 0 /\ mergedBy = NoRun
    /\ sawHold = [r \in Runs |-> FALSE]
    /\ heldAtMerge = FALSE /\ redAtMerge = FALSE

runVars == <<pc, named, mergedHead, mergedBy, sawHold, heldAtMerge, redAtMerge>>

----------------------------------------------------------------------------
(* The world around the runs *)

PushCommit == pr = "open" /\ head < MaxHead /\ head' = head + 1 /\ UNCHANGED <<pr, passed, mainRed, held, runVars>>
HeadPasses == pr = "open" /\ head \notin passed /\ passed' = passed \cup {head} /\ UNCHANGED <<pr, head, mainRed, held, runVars>>
MainTurns  == mainRed' = ~mainRed /\ UNCHANGED <<pr, head, passed, held, runVars>>
\* prHoldAt refuses a hold on a pull request that is not open; a lift needs no host call.
Hold       == pr = "open" /\ ~held /\ held' = TRUE /\ UNCHANGED <<pr, head, passed, mainRed, runVars>>
Lift       == held /\ held' = FALSE /\ UNCHANGED <<pr, head, passed, mainRed, runVars>>

----------------------------------------------------------------------------
(* A run *)

Refuse(r, why) == pc' = [pc EXCEPT ![r] = why]

\* The person looks at the pull request and names a head: the current one, or one they saw earlier.
Start(r, h) ==
    /\ pc[r] = "idle" /\ h \in 1..head
    /\ named' = [named EXCEPT ![r] = h]
    /\ pc' = [pc EXCEPT ![r] = "started"]
    /\ UNCHANGED <<pr, head, passed, mainRed, held, mergedHead, mergedBy, sawHold, heldAtMerge, redAtMerge>>

\* The first round of reads and the decision (handMerge), in the order of its refusals.
Read(r) ==
    /\ pc[r] = "started"
    /\ sawHold' = [sawHold EXCEPT ![r] = held]
    /\ IF pr # "open" THEN Refuse(r, "pr-not-open")
       ELSE IF head # named[r] THEN Refuse(r, "head-moved")
       ELSE IF HoldRead \in {"once", "twice"} /\ held THEN Refuse(r, "person-hold")
       ELSE IF (IF ReviewBound THEN head \notin passed ELSE passed = {}) THEN Refuse(r, "not-passed")
       ELSE IF mainRed THEN Refuse(r, "default-branch-red")
       ELSE pc' = [pc EXCEPT ![r] = "decided"]
    /\ UNCHANGED <<pr, head, passed, mainRed, held, named, mergedHead, mergedBy, heldAtMerge, redAtMerge>>

\* The second read of the head, immediately before the merge call.
Reread(r) ==
    /\ pc[r] = "decided"
    /\ IF head # named[r] THEN Refuse(r, "head-moved")
       ELSE IF HoldRead = "twice" /\ held THEN Refuse(r, "person-hold")
       ELSE pc' = [pc EXCEPT ![r] = "pinned"]
    /\ UNCHANGED <<pr, head, passed, mainRed, held, named, mergedHead, mergedBy, sawHold, heldAtMerge, redAtMerge>>

Merged(r) ==
    /\ pr' = "merged"
    /\ pc' = [pc EXCEPT ![r] = "merged"]
    /\ mergedHead' = head /\ mergedBy' = r
    /\ heldAtMerge' = held /\ redAtMerge' = mainRed
    /\ UNCHANGED <<head, passed, mainRed, held, named, sawHold>>

NotMerged(r, why) ==
    /\ Refuse(r, why)
    /\ UNCHANGED <<pr, head, passed, mainRed, held, named, mergedHead, mergedBy, sawHold, heldAtMerge, redAtMerge>>

\* The merge call where the host compares the head itself, or where nothing compares it.
MergeCall(r) ==
    /\ pc[r] = "pinned" /\ Pin \in {"atomic", "none"}
    /\ IF pr # "open" THEN NotMerged(r, "host-refused")
       ELSE IF Pin = "atomic" /\ head # named[r] THEN NotMerged(r, "head-moved-at-host")   \* the code reports head-moved
       ELSE IF HoldRead = "host" /\ held THEN NotMerged(r, "person-hold")
       ELSE Merged(r)

\* The merge call where the script reads the head and compares ...
ScriptView(r) ==
    /\ pc[r] = "pinned" /\ Pin = "reread"
    /\ IF pr # "open" THEN NotMerged(r, "host-refused")
       ELSE IF head # named[r] THEN NotMerged(r, "head-moved")
       ELSE /\ pc' = [pc EXCEPT ![r] = "viewed"]
            /\ UNCHANGED <<pr, head, passed, mainRed, held, named, mergedHead, mergedBy, sawHold, heldAtMerge, redAtMerge>>

\* ... and then merges whatever the head is by then.
ScriptMerge(r) ==
    /\ pc[r] = "viewed"
    /\ IF pr # "open" THEN NotMerged(r, "host-refused")
       ELSE IF HoldRead = "host" /\ held THEN NotMerged(r, "person-hold")
       ELSE Merged(r)

Next ==
    \/ PushCommit \/ HeadPasses \/ MainTurns \/ Hold \/ Lift
    \/ \E r \in Runs :
         \/ \E h \in Heads : Start(r, h)
         \/ Read(r) \/ Reread(r) \/ MergeCall(r) \/ ScriptView(r) \/ ScriptMerge(r)

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* What must always hold *)

TypeOK ==
    /\ pr \in {"open", "merged"} /\ head \in Heads /\ passed \subseteq Heads
    /\ mainRed \in BOOLEAN /\ held \in BOOLEAN
    /\ pc \in [Runs -> {"idle", "started", "decided", "pinned", "viewed", "merged"} \cup Refusals]
    /\ named \in [Runs -> 0..MaxHead]
    /\ mergedHead \in 0..MaxHead /\ mergedBy \in Runs \cup {NoRun}
    /\ sawHold \in [Runs -> BOOLEAN]
    /\ heldAtMerge \in BOOLEAN /\ redAtMerge \in BOOLEAN

\* The commit that was merged is the one the person named.
MergedTheNamedHead == pr = "merged" => mergedHead = named[mergedBy]

\* The commit that was merged had green checks and a passed review of its own.
MergedHeadPassed == pr = "merged" => mergedHead \in passed

\* A hold that was on record when a run made its reads stops that run.
HoldOnRecordStops == pr = "merged" => ~sawHold[mergedBy]

(* Two things a person may expect and no reading rule gives: the properties of the "cost" rows *)

\* No pull request is merged while a hold on it is on record.
NotHeldAtMerge == pr = "merged" => ~heldAtMerge

\* No pull request is merged while the default branch is red.
MainGreenAtMerge == pr = "merged" => ~redAtMerge

----------------------------------------------------------------------------
(* "This never happens": each must be VIOLATED, to show the model reaches the case *)

NeverMerged        == pr # "merged"
NeverMergedLater   == mergedHead <= 1
NeverHeadMoved     == \A r \in Runs : pc[r] # "head-moved"
NeverStoppedByHold == \A r \in Runs : pc[r] # "person-hold"
NeverNotPassed     == \A r \in Runs : pc[r] # "not-passed"
NeverRedMain       == \A r \in Runs : pc[r] # "default-branch-red"
NeverSecondMerge   == \A r \in Runs : pc[r] # "host-refused"
\* the host itself refused a run that had passed both of its own reads of the head
NeverPinRefused    == \A r \in Runs : pc[r] # "head-moved-at-host"
=============================================================================
