| Task | Arm | Runs | Checks | Mean pass | Compactions / folds | Re-reads | Recall-type calls | Peak | Mean ctx | Warm flash | Warm Sonnet |
|---|---|---|---|---|---|---|---|---|---|---|---|
| cons | none | 3 | 16/16 16/16 16/16 | 100% | 0.0 / 0.0 | 0.0 | 0.0 | 98K | 61K | $0.0477 | $0.9603 |
| cons | full | 3 | 15/16 16/16 16/16 | 98% | 3.7 / 0.0 | 0.0 | 0.0 | 42K | 29K | +53% | +38% |
| cons | mask | 3 | 16/16 16/16 16/16 | 100% | 2.3 / 0.0 | 0.0 | 0.0 | 42K | 30K | +42% | +27% |
| cons | blocks | 3 | 16/16 16/16 16/16 | 100% | 0.0 / 9.3 | 0.0 | 1.0 | 35K | 25K | +22% | +10% |
| cons | blocksdef | 3 | 16/16 16/16 16/16 | 100% | 0.0 / 6.0 | 0.0 | 0.0 | 40K | 23K | -5% | -15% |
| cons | live | 3 | 16/16 16/16 16/16 | 100% | 5.7 / 0.0 | 0.0 | 0.0 | 72K | 47K | +12% | +8% |
| cons | bili | 3 | 16/16 16/16 16/16 | 100% | 0.0 / 0.0 | 0.0 | 4.7 | 81K | 49K | +23% | +17% |
| mara | none | 3 | 44/44 44/44 44/44 | 100% | 0.0 / 0.0 | 0.0 | 0.0 | 159K | 81K | $0.0610 | $1.2809 |
| mara | full | 3 | 39/44 33/44 35/44 | 81% | 3.3 / 0.0 | 0.0 | 0.0 | 42K | 29K | +6% | -7% |
| mara | mask | 3 | 34/44 37/44 37/44 | 82% | 2.3 / 0.0 | 0.0 | 0.0 | 42K | 30K | +16% | +3% |
| mara | blocks | 3 | 44/44 44/44 44/44 | 100% | 0.0 / 10.7 | 0.0 | 14.3 | 36K | 23K | +18% | +2% |
| mara | blocksdef | 3 | 44/44 44/44 44/44 | 100% | 0.0 / 9.0 | 0.0 | 5.3 | 52K | 26K | -5% | -17% |
| mara | live | 3 | 44/44 44/44 44/44 | 100% | 6.3 / 0.0 | 0.0 | 0.0 | 127K | 73K | +6% | +2% |
| mara | bili | 3 | 44/44 41/44 44/44 | 98% | 0.0 / 0.0 | 0.0 | 4.3 | 82K | 47K | -4% | -10% |
| spec | none | 3 | 8/8 8/8 8/8 | 100% | 0.0 / 0.0 | 0.0 | 0.0 | 56K | 35K | $0.0223 | $0.4402 |
| spec | full | 3 | 7/8 7/8 7/8 | 88% | 1.0 / 0.0 | 0.0 | 0.0 | 41K | 29K | +46% | +35% |
| spec | mask | 3 | 8/8 8/8 8/8 | 100% | 0.3 / 0.0 | 0.0 | 0.0 | 41K | 30K | +28% | +18% |
| spec | blocks | 3 | 8/8 8/8 8/8 | 100% | 0.0 / 3.3 | 0.0 | 0.0 | 30K | 20K | +13% | +4% |
| spec | blocksdef | 3 | 8/8 7/8 8/8 | 96% | 0.0 / 3.3 | 0.0 | 0.0 | 32K | 21K | +21% | +11% |
| spec | live | 3 | 8/8 8/8 8/8 | 100% | 2.0 / 0.0 | 0.0 | 0.0 | 41K | 27K | -2% | -9% |
| spec | bili | 3 | 8/8 8/8 8/8 | 100% | 0.0 / 0.0 | 0.0 | 0.0 | 56K | 37K | -10% | -11% |

Failed checks:
- cons full: h2_noise_reason×1
- mara full: h_version_seed×3, h_first_timeout×3, h_failed_count×3, h_de_total×3, h_galloway×3, h_lock×2, h_first_clause_verbatim×2, h_team_q3×2, h_juniper×2, h_vendors×1, h_eastgate_notice×1
- mara mask: h_version_seed×3, h_first_timeout×3, h_first_clause_verbatim×3, h_galloway×3, h_juniper×2, h_lock×2, h_failed_count×2, h_de_total×1, h_vendors×1, h_churn×1, h_team_q3×1, h_eastgate_notice×1, r_meets_all×1
- mara bili: w_rfc_revised_clause×1, h_first_clause_verbatim×1, h_galloway×1
- spec full: t5_rule9_verbatim×3
- spec blocksdef: t3_worst_p99×1
