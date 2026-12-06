| Arm | Runs | Main requests | Aux requests | Uncached input | Cache read | Output | Hit rate | Peak context | Folds |
|---|---|---|---|---|---|---|---|---|---|
| base | 4 | 22.5 | 0.0 | 15,148 | 235,296 | 5,166 | 94.0% | 17,465 | 0.0 |
| r10 | 2 | 26.5 | 2.0 | 21,967 | 244,224 | 8,209 | 91.7% | 15,991 | 4.0 |
| r50 | 2 | 27.0 | 0.0 | 29,512 | 185,984 | 5,244 | 86.3% | 15,416 | 2.0 |
| r10w | 2 | 32.5 | 0.0 | 19,662 | 196,864 | 6,200 | 90.9% | 10,448 | 2.5 |
| r50w | 2 | 29.5 | 1.5 | 18,472 | 250,112 | 6,843 | 93.1% | 15,153 | 1.5 |

Quality per run:

- base-2: checks=22/22, failed=[]
- r10-1: checks=22/22, failed=[]
- r50-1: checks=22/22, failed=[]
- base-1: checks=22/22, failed=[]
- r10w-1: checks=22/22, failed=[]
- r50w-1: checks=22/22, failed=[]
- base-2: checks=22/22, failed=[]
- r10-1: checks=22/22, failed=[]
- r50-1: checks=12/22, failed=[t2_replay_passes,t2_report_exists,t2_report_service,t2_report_keys,t2_report_old_values,t2_report_first_error,t2_report_failed_count,t4_first_timeout,t4_failed_count,t4_config_values]
- base-1: checks=22/22, failed=[]
- r10w-1: checks=22/22, failed=[]
- r50w-1: checks=22/22, failed=[]

USD as measured (provider cache warm throughout):

| Arm | deepseek-v4-pro | deepseek-v4.1-flash | claude-fable-5.2 | claude-opus-5.5 | claude-sonnet-5.5 | gpt-6-astra | gpt-6.1-sol | gemini-3.1-pro-preview | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|
| base | $0.025 | $0.006 | $0.405 | $0.226 | $0.113 | $0.683 | $0.113 | $0.139 | $0.105 |
| r10 | +42.2% | +47.3% | +47.3% | +42.8% | +42.8% | +36.1% | +42.8% | +37.3% | +37.3% |
| r50 | +33.7% | +33.8% | +33.8% | +28.1% | +28.1% | +19.6% | +28.1% | +14.2% | +14.2% |
| r10w | +16.5% | +19.5% | +19.5% | +15.7% | +15.7% | +10.2% | +15.7% | +9.9% | +9.9% |
| r50w | +23.0% | +25.5% | +25.5% | +23.5% | +23.5% | +20.5% | +23.5% | +21.3% | +21.3% |

USD with each turn's first request uncached (user away longer than the cache lives):

| Arm | deepseek-v4-pro | deepseek-v4.1-flash | claude-fable-5.2 | claude-opus-5.5 | claude-sonnet-5.5 | gpt-6-astra | gpt-6.1-sol | gemini-3.1-pro-preview | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|
| base | $0.052 | $0.012 | $0.810 | $0.424 | $0.212 | $1.158 | $0.212 | $0.214 | $0.160 |
| r10 | -0.1% | +3.3% | +3.2% | +3.7% | +3.7% | +4.5% | +3.7% | +10.1% | +10.1% |
| r50 | -3.7% | -2.9% | -2.9% | -3.6% | -3.6% | -4.7% | -3.6% | -4.5% | -4.5% |
| r10w | -23.6% | -21.4% | -21.4% | -20.7% | -20.7% | -19.5% | -20.7% | -15.2% | -15.2% |
| r50w | -0.4% | +1.3% | +1.3% | +1.8% | +1.8% | +2.7% | +1.8% | +5.9% | +5.9% |

