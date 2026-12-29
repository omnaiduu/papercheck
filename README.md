# papercheck

A checker for everyday papers. You describe a rule in plain English, send the papers (PDFs or photos), and get back **pass**, **problem** or **not sure**, with the reason.

First example: compare an order, a delivery note and a bill, and catch a bill that charges for more than was delivered.

**Status:** the model has been tested on its own, and a first version of the [app](app/README.md) is [online](https://papercheck.cloudcreatr2879.workers.dev) with the real model. All seven sample tests gave the right answer there, but on papers used before, so the app's accuracy is not proven yet. Real email works for the owner. The newest changes in this repository are not online yet.

In the model's own test, on 100 order sets, no bad bill was passed as fine. Reading, tricks and wrong papers missed their pass marks.

- [Handoff](docs/HANDOFF.md): where things stand and what comes next.
- [Test results](eval/results/big_test/README.md): scores, prompts and every raw answer.
- [Engineering log](docs/ENGINEERING_LOG.md): what is being done, why, the decisions, the tests and the results.
- [Test papers](eval/data/README.md): 120 sets of invented papers with answers, and the code that makes and checks them.
