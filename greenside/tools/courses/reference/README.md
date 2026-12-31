# Reference cards for measuring the reader

`card_accuracy.py <cards.json> <folder of readings> --list` compares every value at its own address: facility, layout, hole, field, tee or golfers.

| File | What | Used to improve the reader? |
|---|---|---|
| `../../../src/courses/wi.json` | 53 prepared Wisconsin facilities | yes: a result on these says how well it does on cards it was corrected with |
| `unseen.json` | 13 documents typed by eye from the picture **before** any software reading of them was looked at | no. Measured once, and the result is reported as it is |

`layouts: []` means the club's page shows another course's card: any value given to that course is wrong. `doc-johnson` is a card the first file has too, so it is not counted as unseen.
When a card here has been used to correct the reader, move it to the first group and add new unseen ones. The typing was done by software looking at the pictures, not by a person at the club.
