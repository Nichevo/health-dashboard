# Roadmap

Build phases agreed from the spec and mockups.

1. **Foundation (done)**: app shell for phone / Fold / tablet / desktop,
   Google sign-in, sheet read and write by header and date, Settings and Tests
   tabs, offline cache and log queue, Today, Log (weight, ketosis, blood
   pressure, fasting, exercise, supplements, meal note), Weight and BMI, Tests
   (list, add a test, results over time, rounds), privacy guards and CI.
2. **Body signals (done)**: reads the Oura Daily and Oura Workouts tabs by
   header. Sleep (last 7 nights vs the 7 before and a baseline period, weekly
   score, night of the week, bed and wake times), Activity (today vs walking,
   steps and strength targets, a week grid, weekly charts, walking vs that
   night's sleep), Heart rate after each keto start, Blood pressure (limits,
   baseline week and mornings-a-week schedule from Settings), Past journeys
   from a History tab in the sheet (columns: Journey, Date, Weight (kg),
   Calories, Carbs, Ketosis, Fast hours, Steps). Oura values are available to
   tests as sources and outcomes. A new device can pick the sheet from a list.
   **Status page (done)**: under Settings. Shows what needs updating (each
   feed's last date vs a rhythm set in Settings), what's missing (empty
   settings, missing tabs, gaps in the data, journeys without food data) and
   what's planned, read from an optional Roadmap tab in the sheet (Item, Area,
   Status, Notes). Today links to it when something is due.
3. **Food (done)**: Trends gets a Body | Food switch. Six food pages read the
   food tabs by header (tab names can be changed in Settings): Food (FatSecret
   Daily totals vs the week before and a baseline, net carbs coloured by
   next-morning ketosis, carb sources from FatSecret Entries, loaded only for
   recent dates and cached), Histamine and FODMAP (FatSecret and meal-note days
   both counted, sources from the Dashboard feed tab, antihistamine days),
   Portions (container foods from the Portion feed tab and its pattern table,
   big days, foods to watch), Fasting (goal from Settings), Drinks (My Water)
   and Supplements (marks vs the Plan tab). Food and drink values are test
   sources and outcomes, and the Status page checks the food feeds.
4. **Tests, deeper (done)**: the Tests tab gains kinds beyond compare. Event
   tests count how long recovery takes after something happens (weight back,
   ketosis back). Alerts compare a value's last 28 days with the 28 before and
   show on Today when one is rising. History questions (seasonal patterns,
   illness early warning from skin temperature, supplement markers) run from
   the years in the sheet. Planned tests show their status as text, e.g.
   glucose tests waiting for a CGM tab. A retest_after_days column brings a
   finished test back on Tests and Status. Compare tests can limit both sides
   ("below 100"), and dates and times typed into the sheet are read correctly.
5. **Past journeys, deeper**: compare sleep, heart rate and blood pressure
   across journeys, not just weight and food.
