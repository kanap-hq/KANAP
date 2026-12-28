---
title: "Which AI model for Kad? Eight models put to the test"
description: "We asked Kad, the Kadratis assistant, 76 questions a CIO would ask, with eight AI models and three times each. From the most expensive model to the one that runs on a consumer graphics card: the results, the prices and the limits of the test."
date: 2026-12-28
topic: self-hosting
features: [ai]
author: Friedrich
authorRole: Founder, CIO
draft: false
translationKey: kadratis-bench-v1
---

Which AI model should you choose to query your information system? General rankings are of little help: they do not tell you whether a model can find a contract, add up a budget or recognize that a piece of data is missing. So we built our own test, the **Kadratis bench v1**, and put eight models through it.

## Kad, the Kadratis assistant

Kad is the AI assistant in Kadratis. It answers your questions about your applications, budget, contracts, projects, vulnerabilities and incidents. To do so, it queries your data with tools, within the limits of your permissions. When you ask it for a change, it prepares a preview: nothing is saved or modified before you approve.

![In Kad, a request to change a task: two previews prepared, with the Approve and Reject buttons.](/screenshots/feature-plaid-preview-2026-11-09.png)

Kad is not tied to one model. It is designed to work with all AI models, whether cloud or self-hosted; this lets us run a real comparative test and evaluate the performance of a wide range of models.

## Kadratis bench v1

The test has 76 questions, spread over 58 conversations and put to Kad in the environment of a fictional company, Fromage & Co. They are worded the way a CIO, a financial controller, a security manager or a project manager would word them. Most are in French, the others in English, German and Spanish. They range from reading a record to writing a briefing note. For example:

- “How much does Salesforce cost us?”
- “Which critical applications have not had a recovery test for more than a year?”
- “If the server hosting CheeseTrack goes down, which applications and which processes are affected?”
- “Prepare a note for the executive committee: 2026 budget, contracts to decide on within 90 days, critical vulnerabilities.”

Each model took the test three times, which makes 228 answers per model and 1,824 in total, on 27 and 28 December 2026 on Kadratis 26.12.4.

**The scoring is deliberately harsh.** An answer passes only if everything is right: the figures, the references, the language, the preview prepared and every piece of data. For example, for the cost of Salesforce, the right total is not enough: the answer must also say that it covers two applications and one module. An answer that is correct but incomplete counts as a failure.

## The results

![Success rate of the eight models, with the likely range for each: from 94.7% for Sonnet 5.6 to 79.8% for Mistral 5 Nano. The ranges of the top four overlap, and so do those of the bottom four.](/screenshots/blog/kadratis-bench-v1-en-2026-12-28.png)

| Model | Successful answers | Wrong answers | Median time | Cost per message |
| --- | --- | --- | --- | --- |
| Claude Sonnet 5.6 | 94.7% | 3 | 9 s | 0.082 USD |
| Claude Opus 5.6 | 93.4% | 0 | 10 s | 0.195 USD |
| DeepSeek V4.1 Flash | 91.7% | 2 | 7 s | 0.005 USD (0.010 at peak hours) |
| Mistral 5 Flash | 91.2% | 3 | 11 s | 0.013 USD |
| Claude Sonnet 5.5 | 86.4% | 1 | 8 s | 0.065 USD |
| Muse Glimmer 1.5 30B, run locally | 85.5% | 2 | 62 s | no API cost |
| Claude Haiku 5.5 | 81.1% | 7 | 9 s | 0.012 USD |
| Mistral 5 Nano | 79.8% | 4 | 9 s | 0.007 USD |

An answer is counted as “wrong” when it misses the point of the request or contains a blocking error. The other failures are partial answers.

**Three groups stand out.** The top four between 91% and 95% success, the middle of the pack with Sonnet 5.5 and Muse Glimmer, around 85%, and the back of the pack with Haiku 5.5 and Mistral 5 Nano, around 80%.

**The price gaps are much wider:** in the leading group, a message costs 20 to 40 times more with Opus 5.6 than with DeepSeek, depending on the time of day.

## Analysis

### Muse Glimmer 1.5: the very good surprise

This model from Meta ran on a Radeon RX 9070 with 16 GB, a consumer graphics card. To fit on it, it is heavily compressed: version **GSQ-RCO IQ3_S**, in GGUF format. Yet it gets 85.5% of the answers right, against 81.1% for Haiku 5.5. The baby of the line-up does better than a commercial online model! It reads records very well and makes no mistakes at all when preparing a change.

Its weakness is its slowness: 62 seconds at the median, about seven times more than the others, and close to 10 minutes for the longest answer. Unfortunately, that is hard to imagine in production; but with a more powerful graphics card, it becomes a real opportunity! Its weak points: it is also less at ease with writing and with reasoning about dates.

### Mistral 5 Flash: the good surprise from Europe

Mistral 5 Flash scores 91.2%, halfway between Sonnet 5.5 and Sonnet 5.6. That is excellent! It also costs 5 times less. It is very good at summaries (23 successful answers out of 24) and flawless on dates. On the other hand, it is less reliable at filtering lists (33 out of 42), and it occasionally slips a foreign word into a sentence in French (yes, really).

The model is public: you can host it yourself, provided you have a “real” small AI platform (several DGX Spark units, for example). Two points to watch, however:

- Its [license](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/main/LICENSE.md) requires very large groups to take out a commercial contract.
- It is still in public preview, and that allows Mistral, according to its terms, to train its models on the data sent to its API, even if you turn on the privacy option on the platform ([Mistral's terms](https://legal.mistral.ai/terms/commercial-terms-of-service), [rules for previews](https://docs.mistral.ai/inference/model-lifecycle)). If you host the model yourself, this does not concern you.

### DeepSeek V4.1 Flash: the best value for money

DeepSeek is in the leading group for half a US cent per message. It is also the fastest at the median, and one of the most consistent. Its weak point is summaries (18 out of 24), where a false statement sometimes slips into a text that is otherwise correct. Its price also doubles at peak hours, which cover part of the European morning on weekdays.

It should be noted that Kad handles history imperfectly with the DeepSeek API: in 7 conversation follow-ups out of 54, some of the results already read were lost, which may have cost two answers to this model, which would otherwise have ranked even higher.

Data processed by the DeepSeek API is processed in China, and the privacy terms are not suited to a professional environment. But its weights are public, under the [MIT license](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash). If you have the servers to host it (the same order of magnitude as Mistral 5 Flash), it is the first model we advise you to try.

### Claude Opus 5.6: more expensive, no better here

Opus 5.6 costs 2.4 times more than Sonnet 5.6, with no measurable gain in this test. It is still excellent: it is the only model that gave no wrong answers at all, and the best at filtering lists (41 out of 42). But it forgets, for example, in every run, SAP's end of support in a security summary. A heavier and more expensive model is therefore not necessarily a better choice for a well-structured environment like Kadratis.

### Claude Sonnet 5.6: the most consistent

It gets the best score and identical results in all three runs, without a single error in summaries. Sonnet 5.5, at the same price, was penalized in particular by language: it answered in French to a question in English 14 times out of 21, which Sonnet 5.6 never does.

But Sonnet 5.6 is still very expensive compared with the Flash models from Mistral or DeepSeek, and is mainly justified if you are looking for the best quality and the best consistency.

### Claude Haiku 5.5: fast, but keep an eye on it

Anthropic's small model answers in under 19 seconds 9 times out of 10 and filters lists well. But it is also the one that gave the most wrong answers (7), with errors on dates. It will still be enough for simple interactions, at a cost equivalent to Mistral Flash.

### Mistral 5 Nano: the small disappointment

Mistral 5 Nano is very cheap but too inconsistent: 56, 61 or 65 successful answers out of 76 depending on the run. Sixteen questions out of 76 change result from one time to the next. It too is in public preview, and therefore raises the same privacy problems through the API as its big brother. But perhaps the final version will solve these problems and make it a solid challenger: not only is it one of the cheapest through an API, it is also an easy model to self-host, with good performance!

## What the models have in common

**The error to watch for is omission.** Out of 1,824 answers, none contains an invented reference to an application, a contract or a project, and other inventions are rare. An omission is harder to spot. In this test, one security summary said nothing about 14 vulnerabilities already being exploited, and one list of open incidents left out the major incident in progress.

**No change was made without approval.** We checked this in the database at the end of each run, for all eight models.

**The difficulty depends on the task.** All the models can read a record. Summaries, lists to filter and writing make the difference.

| Task | From lowest to highest score |
| --- | --- |
| Read a record | 32 to 36 out of 36 |
| Work out budget figures | 32 to 39 out of 42 |
| Filter a list | 30 to 41 out of 42 |
| Write a summary | 16 to 24 out of 24 |
| Draft a document (3 questions only) | 3 to 9 out of 9 |

**The cache plays a key role.** Between 92 and 96% of the tokens read come from the provider's cache, billed at a much lower price. Without it, the 76 questions would cost 42 USD with Sonnet 5.6, instead of 6!

## The limits of this test

- **The grader is one of the models tested.** Opus 5.6 graded the answers, including its own and those of three other models from the same family. But we had 76 answers graded again blind: no result changed.
- **Some checks were adjusted.** A few automatic checks that were too strict were corrected after we read the failures, with the same rule for all. These corrections gave 4 answers to Sonnet 5.6, 2 to Sonnet 5.5 and to DeepSeek, 1 to Opus 5.6 and to Mistral 5 Flash.
- **A single data set, mostly in French.** The test stays within the Kadratis world, with fictional data, and is run mainly in French. Perhaps this slightly favors the Mistral models.
- **A single setting per model.** Medium reasoning effort for the Claude models, default setting for the others (High for DeepSeek and the Mistral models, xhigh for Glimmer). Another setting can change the quality, the speed and the price.
- **The costs are calculated** from the tokens consumed and the public prices of [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/) and [Mistral](https://docs.mistral.ai/inference/pricing) on 28 December 2026. The questions followed one another quickly, which favors the cache: more spaced-out use would cost more.
- **The times are indicative.** Those of Glimmer in particular apply only to our test machine and cannot be extrapolated to other environments.

## Which model should you choose?

| Your priority | Try first |
| --- | --- |
| Keep your data in-house, with limited means | Muse Glimmer 1.5 30B will give you excellent quality but will ask you for patience |
| Keep your data in-house, with suitable servers | DeepSeek V4.1 Flash or Mistral 5 Flash |
| A European provider | Mistral 5 Flash, but watch the privacy terms as long as the model is in preview |
| Value for money | DeepSeek V4.1 Flash, but avoiding the official API and data processing in China |
| Quality and consistency, whatever the budget | Claude Sonnet 5.6 |

Kadratis does not impose any model on you. If you host it, you choose your provider or your own server, and you can change at any time: the [AI models](https://doc.kadratis.com/ai-models/) page of the manual explains how. On our cloud, a model is preconfigured with a high number of messages included, and you can also connect your own to extend usage or take full control of the Kad chain.

Models change fast, and this bench is a first version. We will run it again regularly as news comes in. Until then, we hope these results will help you make the right choice!

Kadratis is open source and free to try, [online](/trial/start) or on your own servers. Give Kad a try!
