| run | checks | requests | uncached in | cache-read in | hit rate | output | peak ctx | final ctx | folded | kept | recalls | tokens |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| warm-baseline | 22/22 | 24 | 17778 | 273152 | 0.939 | 6044 | 21475 | 21475 | 0 | 0 | 0 | provider-reported |
| cold-baseline | 22/22 | 23 | 12373 | 204288 | 0.943 | 4719 | 14526 | 14526 | 0 | 0 | 0 | provider-reported |
| warm-blocks-r10 | 22/22 | 26 | 40072 | 240000 | 0.857 | 7464 | 19848 | 10972 | 4 | 3 | 0 | provider-reported |
| cold-blocks-r10 | 22/22 | 27 | 36702 | 134912 | 0.786 | 7215 | 9111 | 7906 | 5 | 0 | 0 | provider-reported |
| warm-blocks-r50 | 22/22 | 27 | 26596 | 178944 | 0.871 | 5541 | 12337 | 12337 | 1 | 0 | 0 | provider-reported |
| cold-blocks-r50 | 22/22 | 25 | 21635 | 145152 | 0.87 | 4982 | 10889 | 10889 | 2 | 0 | 0 | provider-reported |

USD for the same token counts under each model's prices:

| run | deepseek-v4-pro | deepseek-v4.1-flash | claude-fable-5.2 | claude-opus-5.5 | claude-sonnet-5.5 | gpt-6-astra | gpt-6.1-sol | gemini-3.1-pro-preview | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|
| warm-baseline | 0.0297 | 0.0071 | 0.4742 | 0.2644 | 0.1322 | 0.7976 | 0.1322 | 0.1627 | 0.122 |
| cold-baseline | 0.022 | 0.0053 | 0.3533 | 0.1971 | 0.0986 | 0.5949 | 0.0986 | 0.1222 | 0.0917 |
| warm-blocks-r10 | 0.0465 | 0.0112 | 0.7473 | 0.3976 | 0.1988 | 1.1141 | 0.1988 | 0.2177 | 0.1633 |
| cold-blocks-r10 | 0.0415 | 0.0102 | 0.6826 | 0.3548 | 0.1774 | 0.9544 | 0.1774 | 0.187 | 0.1402 |
| warm-blocks-r50 | 0.0325 | 0.0079 | 0.5234 | 0.2796 | 0.1398 | 0.7884 | 0.1398 | 0.1555 | 0.1166 |
| cold-blocks-r50 | 0.0273 | 0.0067 | 0.4447 | 0.2368 | 0.1184 | 0.6647 | 0.1184 | 0.1321 | 0.0991 |

