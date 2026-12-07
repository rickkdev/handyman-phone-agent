# Callbacks

## Sub-features

Reception simulation, saved summaries, provisional callback reservation, owner confirmation, and tenant isolation.

## How to get to it (user POV)

Open Empfang testen in a business with approved knowledge. Enter a caller and request, choose an available future callback slot, and save the simulated reception. Open the callback calendar and explicitly confirm the requested callback.

## Driving it with Playwright

The driver fills `#reception-form`, chooses a future Monday in `#reception-date`, selects `#availability .slot`, and submits. It confirms one saved call and one requested callback through read-only state. It opens the matching date in the calendar, clicks `[data-confirm]`, and applies the confirmation with `#apply-callback`. The second owner's saved calls stay empty.

## Gotchas

The reception modal is labelled as a simulator and makes no telephone call. A provisional callback is never a confirmed work appointment. Actual speech, caller identity transmission, provider summaries, and simultaneous telephone calls require separate live acceptance.
