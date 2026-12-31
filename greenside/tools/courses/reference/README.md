# Reference cards for measuring the reader

`card_accuracy.py <cards.json> <folder of readings> --list` compares every value at its own address: facility, layout, hole, field, tee or golfers.

| File | What | Used to improve the reader? |
|---|---|---|
| `../../../src/courses/wi.json` | 53 prepared Wisconsin facilities | yes: a result on these says how well it does on cards it was corrected with |
| `first_unseen.json` | 13 documents (Wisconsin), typed by eye from the picture before any software reading of them was looked at. First and only honest result: 554 values called certain, 111 of them wrong, all read correctly from a **sister course's** card | yes, since that result |
| `second_unseen.json` | 14 entries (Illinois, Michigan, Minnesota, Wisconsin), typed and committed before the first reading. First and only honest result: 792 values called certain, 39 of them wrong (95.1% right), again only **another course's** card | yes, since that result |

`layouts: []` means the club's page shows another course's card: any value given to that course is wrong. A `doc-` entry is a document read by itself, without a course. `doc-johnson` is a card the first file has too, so it is not counted as unseen.
Both sets have now been used, so a result on them no longer says how well the reader does on a new card: the next measurement needs a third set.
When a card here has been used to correct the reader, move it to the first group and add new unseen ones. The typing was done by software looking at the pictures, not by a person at the club.
