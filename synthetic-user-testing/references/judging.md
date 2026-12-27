# From runs to findings

A finding is something that happened at a numbered step. If it cannot be pointed at, it is an opinion and stays out.

## What to look for in a log

| In the log | Usually means |
|---|---|
| `changed: false` on a press | A dead control, or one whose response cannot be seen |
| `buried` on a look | A control entirely hidden under something else. The participant is not told, because a person would not know. If they then get stuck, this is why |
| `blind` on a look | An embedded frame or component, such as a payment form, that the tool cannot read or press. A goal that ends here is not covered, not failed |
| `covered` on a press | Something is lying over the control at this screen size |
| `done` with `finished: false` | The most serious kind: the person leaves believing it worked |
| The same place visited twice in one goal | They could not tell where they were |
| Presses at more than about twice `fewest` | The route exists but is not signposted |
| `wordless` controls the participant avoided or guessed at | An icon that needs a word |
| `small` controls on a phone | Under 24 px, the WCAG 2.2 AA minimum (2.5.8). 44 px is a comfortable target |

Look at the screenshot for a step before writing about it. The log can say a control is fine while the picture shows white text on white.

## Severity

- **blocks**: a goal could not be finished, work was lost, or the person believed something false.
- **slows**: finished, but with wrong turns, dead presses, or guessing.
- **polish**: noticed, and cost nothing.

## Findings file

```json
[
  {
    "title": "The reserve button sits under the cookie bar on a phone",
    "severity": "blocks",
    "evidence": ["first-timer-phone#14", "first-timer-phone#16"],
    "what": "The button was buried under the bar on both looks. The participant saw no way to go on and gave up at step 17.",
    "why": "Nobody can reserve on a phone until the bar is dismissed, and nothing says so.",
    "fix": "Give the page bottom padding equal to the bar's height."
  }
]
```

One cause is one finding, however many participants met it. List every step as evidence.

## Before reporting a problem

Repeat it once in a fresh session. Slow loading, leftover data and a mistake by the tester all look like product faults the first time. If it does not happen again, say so or leave it out.

## What this cannot tell you

Simulated participants share one mind, so three of them agreeing is one opinion, not three. Do not report percentages, satisfaction scores, or invented quotes. They read faster and more patiently than people, so a clean run is weak evidence and a failed one is strong. They do not have tremor, low vision, a screen reader or a crying child; those need real testing.
