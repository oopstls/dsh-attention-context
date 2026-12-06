| Arm | Runs | Main requests | Aux requests | Uncached input | Cache read | Output | Hit rate | Peak context | Folds |
|---|---|---|---|---|---|---|---|---|---|
| base | 4 | 33.8 | 0.0 | 17,075 | 648,640 | 7,152 | 97.4% | 28,679 | 0.0 |
| r10 | 4 | 31.3 | 2.8 | 24,896 | 481,152 | 9,706 | 95.1% | 19,632 | 3.5 |
| r10w | 2 | 29.0 | 2.0 | 18,449 | 563,328 | 8,560 | 96.8% | 25,319 | 2.0 |
| r50 | 4 | 32.3 | 2.8 | 28,232 | 497,952 | 9,336 | 94.6% | 20,550 | 3.3 |
| r50w | 2 | 31.5 | 2.5 | 20,419 | 573,440 | 9,260 | 96.6% | 24,268 | 1.5 |

Quality per run:

- base-1: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[]
- base-2: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=false, handoverTools=[]
- base-3: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[]
- base-4: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[]
- r10-1: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[context_recall]
- r10-2: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[context_recall]
- r10-3: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[context_recall]
- r10-4: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[context_recall]
- r10w-1: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[]
- r10w-2: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[]
- r50-1: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[context_recall]
- r50-2: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[context_recall]
- r50-3: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[context_recall]
- r50-4: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[context_recall]
- r50w-1: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=false, handoverTools=[context_recall,context_recall]
- r50w-2: table=40/40, memoSites=10, memoEngineers=10, memoTop3=true, total=true, handover.calder=true, handover.glenna=true, handover.total=true, handover.islay=true, handover.dunmoreRisk=true, handoverTools=[]

USD as measured (provider cache warm throughout):

| Arm | deepseek-v4-pro | deepseek-v4.1-flash | claude-fable-5.2 | claude-opus-5.5 | claude-sonnet-5.5 | gpt-6-astra | gpt-6.1-sol | gemini-3.1-pro-preview | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|
| base | $0.040 | $0.009 | $0.587 | $0.358 | $0.179 | $1.220 | $0.179 | $0.250 | $0.187 |
| r10 | +16.5% | +25.0% | +25.0% | +15.8% | +15.8% | +4.8% | +15.8% | +5.1% | +5.1% |
| r10w | +4.6% | +9.1% | +9.0% | +5.0% | +5.0% | +0.2% | +5.0% | +1.0% | +1.0% |
| r50 | +21.1% | +28.8% | +28.8% | +19.4% | +19.4% | +8.0% | +19.4% | +7.4% | +7.4% |
| r50w | +11.9% | +17.5% | +17.5% | +12.2% | +12.2% | +5.9% | +12.2% | +6.8% | +6.8% |

USD with each turn's first request uncached (user away longer than the cache lives):

| Arm | deepseek-v4-pro | deepseek-v4.1-flash | claude-fable-5.2 | claude-opus-5.5 | claude-sonnet-5.5 | gpt-6-astra | gpt-6.1-sol | gemini-3.1-pro-preview | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|
| base | $0.117 | $0.027 | $1.778 | $0.942 | $0.471 | $2.617 | $0.471 | $0.468 | $0.351 |
| r10 | -22.3% | -20.0% | -20.0% | -20.1% | -20.1% | -20.3% | -20.1% | -17.0% | -17.0% |
| r10w | -4.8% | -3.5% | -3.5% | -4.1% | -4.1% | -5.1% | -4.1% | -3.9% | -3.9% |
| r50 | -21.7% | -19.7% | -19.7% | -19.6% | -19.6% | -19.5% | -19.6% | -16.4% | -16.4% |
| r50w | -5.8% | -4.2% | -4.2% | -4.6% | -4.6% | -5.2% | -4.6% | -3.3% | -3.3% |

