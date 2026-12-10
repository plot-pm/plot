# Worked Example: The Registration Slices

A student portal adds registration for events. This file applies the checks of `SKILL.md` to one feature and its five proposed slices.

## The Feature

Feature 1, "Registration for information events", has three scenarios:

- A student selects an event.
- A logged-in student registers: the portal shows an acknowledgement, sends an email to registration@ and shows a cancel button.
- The student cancels the registration.

Feature 2, "Registration with custom details", adds a details form with validation and pre-fill.

The proposal reads feature 1 as shape V and gives it five slices. The defects below need four of them: slice 1 adds a register button and a confirmation; slice 3 shows a details UI for any user; slice 4 validates the details and displays a warning; slice 5 pre-fills the details for logged-in users.

## Defects in the Five Slices

1. **Feature Overlap:** slices 3, 4 and 5 (details UI for any user, validation, pre-fill for logged-in users) implement the scenarios of feature 2, not of feature 1. The V-shape reasoning has the same error: "validates user input, displays a warning" describes feature 2, because feature 1 has no input fields.
2. **Scattered Slices:** the scenario "Student cancels registration" maps to no slice, so a technical decision fills it or nothing does.
3. **Incomplete Slice:** slice 1 adds a button and a confirmation but registers nothing. It is UI only, not end to end, and it confirms to the user something that did not happen.
4. **Dependency between V slices:** every later slice needs the button of slice 1. A groundwork slice must keep the other slices independent; here the groundwork slice carries no value of its own.
5. **Obfuscated Slices:** slices 3, 4 and 5 change the same design element, the registration form, so ownership of that element is unclear.

## Defects in the Scenarios

1. **Hidden state:** after registration the event shows a cancel button, so the portal must remember who registered. Feature 1 only sends an email, and the list of attendees first appears in feature 2. The boundary rule (who owns the state) shows a data-model element that the V shape does not admit. This is also a Feature Gap between the two features.
2. **Behaviour slicing finds missing scenarios:**
   - Input against output: registration sends an email; cancellation sends nothing.
   - Success against failure: "selects an event" shows the button to any user, but registration needs a login, and no scenario covers an anonymous click or a failed email.

## Corrected Slicing

1. A logged-in student registers for an event: the event shows a register button; the click stores the registration, sends the email and shows the acknowledgement; the event then shows the cancel button. This end-to-end slice is the groundwork and already carries value.
2. A logged-in student cancels a registration: the click shows the acknowledgement, sends a cancellation email and shows the register button again.
3. A visitor who is not logged in clicks register: the portal asks for a login or hides the button. The choice is a product decision.

Feature 2 gets slices 3 to 5 of the proposal, each rewritten to name the part of the form it changes.
