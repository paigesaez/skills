# Writing the plan

Save as `plan.json`, and settle it before any participant opens the app.

```json
{
  "name": "Tool library",
  "url": "http://localhost:3000/",
  "participants": [
    { "id": "first-timer", "brief": "You borrowed a drill from a neighbor once. You have never seen this site and do not know its words.", "goals": ["reserve", "change-mind", "find-again"], "frames": ["phone", "desktop"] },
    { "id": "regular", "brief": "You reserve tools every week, know exactly what you want, and type rather than browse.", "goals": ["reserve"], "frames": ["desktop"] }
  ],
  "goals": [
    { "id": "reserve", "ask": "Get a drill for Saturday.", "proof": ["Cordless drill", "Saturday", "Reserved"], "fewest": 3 }
  ],
  "not_tested": ["Payment, because the test account has no card"]
}
```

## Participants

A participant earns a place by behaving differently. Three things change behavior:

- **What they know.** A first-timer reads everything and recognizes nothing. An expert skips the reading, types exact values, and changes their mind late.
- **What they are allowed to do.** In an app with roles, make one participant for each set of permissions, signed in with its own test account. The person who cannot see a button is as informative as the one who can.
- **What they hold.** Phone and desktop are different products. Run the main goals on both.

Leave out age, hobbies, and a stock-photo name. They change the prose of a report and nothing about the test, and they invite stereotypes about how a group uses software. Use real research on this product's users if the person has any, and say in the report when a participant is a guess.

## Goals

Write what the person wants, never the steps. "Get a drill for Saturday" is a goal. "Click Reserve, then choose a date" hands over the answer. If the goal uses a word that is also a label in the interface, find another word.

A good default set of five covers most products:

1. Make or get the thing the product is for.
2. Change it.
3. Do something you regret, then get back to how it was.
4. Start another without losing the first.
5. Find the first one again and use it.

Goals 3 to 5 find the most, because teams test making far more often than recovering or returning.

- `proof`: words that must be on screen for the goal to count. Choose what the person would need to see to believe it, not an internal state. Words already on the starting screen prove nothing.
- `fewest`: the fewest presses that could do it. Work it out after the runs, by walking the shortest route once.

## Test data

Many flows quietly do nothing without the right data: an empty list, a missing permission, a category nobody set up. List what each goal needs and set it up first, or the run will report a problem that is only an empty database.
