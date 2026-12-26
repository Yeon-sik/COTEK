# Product registry

| Official English | Korean | Current repository | Target repository | Scope |
|---|---|---|---|---|
| SOMA Personal Ecosystem | 소마 | planned | SOMA | policy and standards |
| COTEK Personal OS | 코텍 | Personal-OS | COTEK | integration, notes, tasks, projects |
| TERON Fitness | 테론 | Yeonsik-Fitness-App | TERON | workouts, meals, body |
| TALA Health | 탈라 | HealthTrace | TALA | health |
| LATO Sleep | 라토 | HealthTrace/apps/lato | TALA/apps/lato | independent sleep app |
| LUCA Finance | 루카 | CashOS | LUCA | personal ledger |
| PRIC Price Tracker | 프릭 | PriceTrace | PRIC | independent general-purpose product and price service |
| PARSE Data Extraction | 파스 | OCR-App | PARSE | independent general-purpose extraction and review |

PRIC and PARSE integrate with SOMA but are not subordinate branded products. LUCA can have independent consumer positioning. Keep English brand tokens uppercase, Korean names two syllables. New app directories use lowercase. Repository rename is separate from app identity migration. Preserve applicationId, bundle identifier, signing, DB names, OAuth redirect URIs, persisted keys, RPCs, JSON enum values and existing IDs. Audit all remote references before and after rename. LATO stays under TALA in the current Flutter workspace.
