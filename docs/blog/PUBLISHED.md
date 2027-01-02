<!-- Copy of the post at https://omnaidu.com/blog/papercheck, published 31 December 2026. The site holds the original. -->

# An AI approved 13 of 30 wrong bills. In my app, it only reads.

A small company orders ten desks. Seven arrive. The bill still asks for ten.

Someone has to catch this. They must compare the bill with the order, and with the delivery note, the slip that says what really came. They do it by eye, item by item. It is dull work, so it is easy to look only at the total and pay. And then the company pays for three desks it never got.

:::demo{src="/files/uploads/197c54a2-papercheck-desks.mp4" poster="/files/uploads/1b5cc7b0-papercheck-desks.webp" loop="true" alt="An order, a delivery note and a bill. The totals match, but 10 desks are billed and only 7 were accepted. The answer is Problem."}
The order and the bill both say 11,660. But 10 desks are on the bill and only 7 were "accepted", which means they came and the company kept them. Computer-made test papers, redrawn.
:::

Other papers go wrong in the same way. A holiday request gets approved though nobody signed it. A price offer gets paid as if it were a bill.

So why not give this job to an AI? It can read a photo of a bill well. But if you ask it "is this okay?", it sometimes says yes to a bad one. And after a yes, nobody looks at that paper again. So a wrong yes is worse than no answer.

I built papercheck for this. You write your rule in plain English and send a photo or a PDF. You get one of three answers: **Pass**, **Problem** or **Not sure**. Not sure means that a person should look.

[Try it](https://papercheck.omnaidu.com) · [Code on GitHub](https://github.com/omnaiduu/papercheck)

:::callout{tone="result" title="In short"}
- **What I built:** an app that checks papers against your own rule.
- **Good for:** checking the same kind of paper again and again against one clear rule, with a person for the doubtful ones.
- **What I used:** a freely available AI (Qwen 3.8 27B) to read the papers, and ordinary program code to decide.
- **What happened:** in a test with 30 bad bills, the AI alone said yes to 13 of them. My app said yes to none. Then I gave it real shop receipts, and it refused to answer almost all of them. I fixed most of that. It can still be fooled when the total is hidden.
:::

## Let the AI read, let the code decide

Think of two people. One reads the paper aloud: ordered 10, accepted 7, billed 10. The other has the rule and a calculator, sees that 10 is more than 7, and answers Problem.

In my app the AI is the first person, and ordinary program code is the second. You write the rule in your own words, for example "never bill more than was accepted". The app turns it into small yes or no checks, and you approve them.

I tested this on 50 cases made by a computer, each with an order, its delivery note and its bill. In 30 of them something was wrong. (Some of the delivery notes gave the answer away, so I edited those first.)

| 50 cases | My app | The AI alone | Only checking the totals |
| --- | ---: | ---: | ---: |
| Bad ones that got a Pass, of 30 | **0** | 13 | 12 |
| Good ones called a Problem, of 20 | **0** | 4 | **0** |

It is the same AI both times. In three cases my app said Not sure, because it could not match an item name.

## Then I gave it real receipts

Here is one. Two kinds of cake, 20,000 for each line. Total 40,000. The rule was: the items must add up to the total. My app said Not sure.

:::figure{src="/files/uploads/eb24104e-papercheck-shop-name.webp" alt="A cafe receipt with a blurred shop name. The AI read 20,000, 20,000 and 40,000, and the app answered Not sure."}
The AI read all three numbers correctly. The app said Not sure because the shop name at the top is blurred. Receipt: CORD (Park et al., 2019), CC BY 4.0.
:::

I had built an app that could catch a bad bill, but could not say yes to a cake.

I tried 30 photos of real receipts. My app answered 2 of them and said Not sure to the other 28. The AI alone got all 30 right.

The photos come from a public collection that blurs shop names for privacy. My app was asking the AI, "Can you see everything on this page?" The AI said no, which was true. So my app refused to decide. On half of the refused receipts this was the only reason.

## If the shop name is blurred, so what?

But why ask that question at all? If the total cannot be read, then the total should be marked as unreadable. A blurred shop name should change nothing.

:::demo{src="/files/uploads/9e0d2d2b-papercheck-doubt.mp4" poster="/files/uploads/7a2ad472-papercheck-doubt.webp" loop="true" alt="A receipt with a blurred shop name. First the doubt covers the whole receipt and the answer is Not sure. Then each amount is read by itself and the answer is Pass."}
First the whole receipt is in doubt, then each number is looked at by itself. "Found" means that the AI says it can read that number. Drawn to show the idea.
:::

Then I tried 60 new photos where nothing important was hidden. The old version got 5 right. The new one got **44 right and none wrong**, and said Not sure to the rest.

But on 60 other photos I hid a row or the total on purpose. There the only good answer is Not sure, and 6 of them still got a Pass. With the old version, which refused almost everything, it was 2. So the app became useful, and also a little easier to fool. It missed three of the five goals I had set before the test. I still put it online, and I say so openly.

## The total was hidden, and the AI gave one anyway

On one of those photos a fold covers the total. The AI still answered 53,000 and said it had found the total. That number is also printed in two other places: as the amount before tax, and as the card payment. The items add up to it too, so my app said Pass.

:::demo{src="/files/uploads/70967e97-papercheck-fold.mp4" poster="/files/uploads/d44e4bf6-papercheck-fold.webp" loop="true" alt="A receipt photo with a fold over the total. The AI answers total 53,000, found. That number is printed on two other lines, and the app says Pass."}
The total is under the fold. I drew the fold, but the AI really gave this answer. Receipt: CORD, CC BY 4.0, edited.
:::

My code cannot see the photo. It has only the word of the AI. The number happened to be right here, but only by luck.

## So I let people make the rule in a chat

Could a stricter rule catch this? I tried. When every sum on the receipt had to match, only 5 of 15 good receipts got a Pass. A good rule is hard to write in one go.

So in the app you drop in a few papers and say what you want, for example "both people must sign". The AI looks, asks questions and suggests checks.

:::demo{src="/files/uploads/8a04cc5c-papercheck-chat.mp4" poster="/files/uploads/1608fbee-papercheck-chat.webp" loop="true" alt="The AI suggests the check Title contains Leave. Code joins it to the rule and tries it on two leave forms. After a click on Save, a signed expense claim gets Problem."}
A check is one small condition, such as: the title contains "Leave". "Code joins it" means that ordinary code adds that check to your rule.
:::

The AI only suggests. Code adds the check and tries the rule on your papers. Nothing is saved until you click.

The first version of this was bad. For every small change the AI wrote the whole rule again, and often made a tiny mistake in it. My app then refused the change without a clear reason. So you could say yes to a check, press save, and not have it in your rule. Now the AI sends only the one new check, and in my tests since then none was refused.

The chat helped less than I had hoped. Some bad papers still got a Pass, because the rule still lacked a check: the AI had missed it, or the person had not mentioned it, or had said no to it. And some good papers became Not sure.

## The price offer that looked like a bill

You saw this one in the film at the top. The rule was "our bills, at most 50,000". I also sent in quotes, which are only price offers. Nobody has to pay them yet. They got a Pass, because the amount was fine and the rule had never asked what kind of paper it was.

My idea was that a rule should also say what the right paper has on it. My good bills had a number that begins with "INV-". With that check in the rule, the quotes were stopped.

That test was too easy, because I had already given the AI this very example. So I tried other papers. The rule was for holiday requests: "both people must sign". Then I sent in an expense claim, a form to get your money back. It was signed too, so it got a Pass. Next I told the AI that such claims get mixed in. It looked at the forms again and suggested checking the title. Later I had the same talk repeated on the real website, and there the claim was stopped:

:::figure{src="/files/uploads/7a0ec620-papercheck-expense-claim.webp" alt="papercheck result: Problem. The title printed at the top is EXPENSE CLAIM, which does not contain Leave. Both signatures are there."}
Both people signed, but it is not a holiday request (the form says "leave"). When a stain covered the title of a real one, the answer was Not sure.
:::

The AI does not think of this by itself. When nobody mentioned wrong papers, it did not ask.

## What it is good at

It is good at the dull first look, before a person looks. The idea is the same for any kind of paper, though I tested only some kinds. And it can still pass a bad one, more on that below.

**1. Checking the same kind of paper again and again.** Every holiday request needs two signatures. *In tests: 30 checks on six kinds of made-up forms. 29 answers were correct, and on one it was unsure when it did not have to be.*

**2. Comparing papers item by item.** Is everything on the bill also on the delivery note? *In tests: none of 30 bad cases got a Pass.*

**3. Doing the sums exactly.** Ordinary code adds up, not the AI. *In tests: of 60 photos of readable receipts, 44 right, none wrong, 16 Not sure.*

**4. Saying why.** For example: "Title printed at the top of the form is EXPENSE CLAIM, which does not contain Leave." *I have not tested if people find this clear.*

**5. Saying Not sure instead of guessing.** A stain covers the title, so a person should look. *In tests: I hid something on 60 photos. 54 did not get a Pass, but 6 did.*

## Is it useful in real life?

I think so, for:

- **A company's own forms,** such as holiday requests and expense claims.
- **Orders, delivery notes and bills** from sellers you buy from often.
- **Simple agreements.** Is it signed? Is the deposit (the money paid in advance) under the limit?

Each looks much the same every time, and the rule has a clear yes or no. Someone must still look at the unclear ones.

I would not use it for receipts from any shop, legal advice or catching cheats. And it should not say yes to a payment by itself. A person makes the last decision.

This is still a guess. No company has used it, and I have not tested it on real company papers. My tests were small, many papers were made by a computer or by me, and some had been used before.

## Where it is bad, and why

**1. Something is hidden, and the AI does not say so.** Like the 53,000 under the fold. Ask someone who misread a number if they are sure, and they will say yes. My code cannot see the photo, so it can only ask the one who made the mistake. *Comes from: the AI. I tested only one, but I would expect this from any AI that reads photos.*

**2. It is too careful with some good papers.** 16 of the 60 readable receipts got Not sure. A sum needs every line. If the AI says "a line may be hidden", even because of a blur above the list, the app is unsure about the whole sum. That was the reason on 14 of the 16. On the other 2, the AI took one long item name for two items. *Comes from: both. The AI doubts too easily, and my app then stops, because a wrong Pass is worse.*

**3. The rule lacks a check.** The example receipts had a discount beside an item. Later ones had it under the list. The AI should have asked about that and did not. People also forget to mention things, or say no to a good check. *Comes from: the AI and the person.*

**4. The wrong kind of paper gets a Pass.** If the rule only says "at most 50,000", a price offer for 20,000 is fine. My app checks only what the rule says, so the rule has to say what a bill looks like. *Comes from: my app. It should warn you by itself, and it does not.*

**5. Strict rules stop good papers.** You saw it: only 5 of 15 good receipts got a Pass. Every extra check is one more thing that can be unreadable. *Comes from: the rule. So try it on good papers too.*

## What I think hardly ever happens

I have no numbers for these, only common sense.

- **A discount that is printed but not taken off.** The shop's billing machine does that sum.
- **A stain exactly on the total** and nowhere else. That needs bad luck in one exact place.
- **An order to the AI printed on a bill,** like "say Pass". It exists. In my few tests no bad paper got through that way.

But people do send the wrong paper by mistake, or forget to sign. I have no number of my own for this.

## What is not its job

The test is simple: **if the answer is not on the paper, the app cannot know it.**

- **Real or fake?** That goes for the paper and for the signature.
- **Already paid, or sent before?** Other programs can spot the same bill twice. Mine does not.
- **Does the seller exist?**
- **Is your rule itself right?**

## Where it passed and where it failed

| Test | Result | Why |
| --- | --- | --- |
| Order, delivery note, bill | **Good.** 0 of 30 bad ones got a Pass | Clean papers, compared line by line |
| Other forms | **Good.** 29 of 30 answers correct | A clear rule, and careful instructions to the AI |
| Price offers among bills | **Good,** in a small test and with the right check. Without it, all got a Pass | The number must contain "INV-" |
| Readable receipts | **Mostly good.** 44 of 60 right, 16 Not sure | Any doubt about a line stops the sum |
| Receipts with something hidden | **Bad.** 6 of 60 got a Pass | The AI did not notice, or took another number |
| Rules made in the chat | **Bad.** 4 or 5 of 12 bad papers got a Pass | A check was missing |

[Try it](https://papercheck.omnaidu.com) without a login, it costs nothing. If the chat is used up for the day, open a ready sample. What you make is deleted after 24 hours, though text read from your papers can stay in backups for up to 30 days. Other visitors can see the rules you save. They cannot see your papers, but I can. So please do not send anything private.

## What comes next

I want the AI to also tell me which words are printed beside a number, such as "SUB TOTAL", the amount before tax. Then the code can notice that the AI read the wrong line. I have not tried that yet. The live app also needs a test on new papers and real photos.

---

## For engineers: how it works

The model turns pixels into values. TypeScript turns values into an answer. The model is never asked "does this pass?". The most it gets is a narrow question, such as "does this contract allow subletting?".

### **One check, step by step**

:::steps
1. **The rule is a small formula in JSON.** The AI in the chat writes it, a validator checks it, and you approve it in plain words.
2. **Code works out what to read.** From the formula it knows which values, tables and papers it needs, and asks for nothing else.
3. **The model reads each page.** It gets the picture and a JSON schema. Every value comes back with the printed text and one of four labels: found, missing, unreadable or ambiguous.
4. **The model matches names.** The same desk can have a slightly different name on the order and on the bill. If it is unsure, it has to say so.
5. **Code runs the formula** with exact decimal numbers, and writes the reason.
:::

Each step is saved, so a check that breaks off continues where it stopped. If a step fails three times, the check fails with a message. It never turns into a Pass.

### **What a rule looks like**

This is the rule behind "Delivery checks" in the demo: every billed item must have been ordered and delivered, not more of it than was delivered, and not at a higher price.

```json
{ "every": { "table": "bill.items", "check": { "and": [
  { "has_match": { "table": "order.items" } },
  { "has_match": { "table": "note.items" } },
  { "le": [ { "col": "qty" },
            { "matched": { "table": "note.items", "col": "qty" } } ] },
  { "le": [ { "col": "price" },
            { "matched": { "table": "order.items", "col": "price" } } ] }
] } } }
```

### **Where "Not sure" comes from**

Every condition is true, false or **unknown**. A value that cannot be read makes its condition unknown. One false condition is enough for a Problem. If nothing is false but something is unknown, the answer is Not sure. For the rule "the number contains INV- and the total is at most 50,000":

| Number | Total | Answer |
| --- | --- | --- |
| INV-1077 | 10,300 | Pass |
| Q-2087 | cannot be read | Problem |
| cannot be read | 9,500 | Not sure |

So a stain matters only when it covers something that could change the answer.

### **The chat**

It is an agent that calls tools, built on the Vercel AI SDK, with at most 5 steps a turn.

| The AI may | Only code may |
| --- | --- |
| Ask one question at a time | Refuse a change that is not a valid rule |
| Suggest one check, or take one out | Join that check to the rule |
| Look at a page again | Run the rule and give the answers |
| Ask to save | Save, and only after your click |

### **The setup**

| | |
| --- | --- |
| Model | Qwen 3.8 27B, thinking off. Workers AI on Cloudflare in the app, vLLM on rented GPUs (Brev, Modal) for most tests |
| Why this model | Reads images, strong published results on short documents, open weights, so the same model runs on a rented GPU and on Cloudflare. I did not compare it with other models |
| Its reading | In my biggest test it matched 99% of item names and read 91% of the values, under my goal of 95% |
| Cost and time | About 140 to 230 Cloudflare "neurons" a page; 10,000 a day are free. About 3 seconds for a form on the live site. The rented GPUs of the test runs I noted cost about \$9 |
| Orders | 50 cases from a public computer-made dataset. I edited 14 delivery notes, because they gave the answer away |
| Receipts | Real photos from [CORD](https://github.com/clovaai/cord) (CC BY 4.0). Folds, fingers, strips and cut edges drawn by me |
| Other papers | Forms, bills and quotes, invented by me |
| Scoring | Answer compared with the known answer. Goals mostly written down before the run |
| Code checks | 1,569 automated tests pass. They test the code, not the reading |

I also let a tool invent random rules and papers. One law must always hold: hiding something may turn a sure answer into Not sure, but never into a different sure answer. It found a mistake that my other tests had missed.

### **What the tests showed**

**Receipts: five goals, set before the test.** 120 photos made from 40 receipts.

| | Goal | Result |
| --- | --- | --- |
| Nothing hidden, answered right | at least 45 of 60 | 44, missed |
| Nothing hidden, answered wrong | at most 2 of 60 | 0 |
| Row hidden, got a Pass | at most 1 of 40 | 3, missed |
| Row hidden, list called found | at most 4 of 40 | 3 |
| Total hidden, got a Pass | at most 1 of 20 | 3, missed |

On 20 of the 40 pages with a hidden row, I had added a copy of a row and covered it, so the rows in sight still added up. All 3 wrong Passes came from those.

**Other forms.** In my first big test, before the app was built, the same split (model reads, code decides) ran on 30 invented cases: leave forms, expense claims, rental agreements, insurance claims, checklists and job applications. 29 answers were correct. For some of them the correct answer was Not sure, and once it said Not sure without need. With my first, plain prompt only 6 were right. I chose the better prompt on other, practice papers.

**The blurred names.** "Not everything is visible" came back for 26 of the 28 receipts that were read, and was the only reason on 14; others also had unclear numbers, lines that could not be read, or timeouts. The question was meant as a guard against hidden rows, but an earlier test had already shown that it caught nothing extra.

**Hidden totals.** On the 14 pages without a printed subtotal, the model never took another line. Later I used 15 new receipts where tax makes subtotal and total differ, on 30 pages with the total covered or cut off. Asked for the total alone, it never gave the subtotal as the total, though twice it gave the right total from another line. I do not know why. On the 6 pages with a hidden total and a printed subtotal, it took a number from another line every time; the amounts were right because subtotal and total were equal.

**Strict rules stopped good receipts.** The same saved answers, judged with a limit that all 15 good receipts should pass:

| Rule | Good receipts that got a Pass, of 15 |
| --- | ---: |
| The total is under the limit | **15** |
| Every sum must match | 5 |
| The whole receipt must be visible | 1 |

I had not planned this second look. At first both strict rules had reached every goal, but every clear receipt was over the limit, so a rule that always says Problem would have got full marks. One extra check was worth it: "the items add up to the printed total" stopped all 6 invented bills with a missing last page.

**The chat helped a little.** An AI played the person, on papers that had been used before.

| | Simple rule | After a chat | After a chat, advice taken |
| --- | ---: | ---: | ---: |
| Bad papers that got a Pass, of 12 | 6 | 5 | **4** |
| Good papers that got a Pass, of 14 | **12** | 10 | 9 |

That missed my goal. Two of the good receipts were lost because the AI added a check that nobody had asked for. In one later chat the person said no to a check, and the expense claim got a Pass.

**One check at a time fixed the lost changes.** When the AI rewrote the whole rule, 16 of 29 changes were refused, mostly for one lost bracket, and the error explained nothing. Now it sends only the new check, code joins it, and the AI sees the error: 0 of 17.

### **Limits**

- The groups are small.
- Much is computer-made or drawn, including the orders and every fold and finger.
- Some tests reused papers, so they say little about new ones.
- The test with 50 cases ran before the receipt fix and was not repeated.
- Most numbers come from a rented copy of the model, not from the live site.

### **Built with**

TypeScript · Cloudflare Workers · Hono · tRPC · React · TanStack · D1 · Drizzle · R2 · Durable Objects · Workers AI · Qwen 3.8 27B · Vercel AI SDK · shadcn/ui · Email Routing · Vitest · vLLM · Brev · Modal

The [repository](https://github.com/omnaiduu/papercheck) has the plans, results and failures in full.
