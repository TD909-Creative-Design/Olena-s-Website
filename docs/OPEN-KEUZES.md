# Open keuzes: behandelingen zonder afgesproken boekingsregel

Status 26 december 2026. Deze 14 behandelingen hebben een duur die niet in de goedgekeurde tabel staat (20, 25, 30, 45, 60, 90 en 120 minuten). Ze houden voorlopig hun eerdere gedrag: **aanvragen via WhatsApp** met de **eerdere opruimtijd als voorbereidingstijd**. In de planner (Instellingen per behandeling) staan ze gemarkeerd met **Controleren**. Er is geen nieuwe regel voor ze bedacht.

De waarden hieronder zijn de standaardwaarden uit de code. Als Olena eerder zelf een andere opruimtijd heeft ingesteld, toont de planner die waarde. Controleer dus de planner op de live site.

| # | Behandeling (NL) | Behandeling (EN) | Duur | Prijs | Nu: route | Nu: voorbereiding | Nu: totaal gereserveerd | Keuze Olena: route | Keuze Olena: voorbereiding |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Wenkbrauwen Epileren & Verven | Eyebrow Shaping & Tinting | 35 min | €40 | WhatsApp | 5 min | 40 min | | |
| 2 | PRX-T33 Gezicht + Hals | PRX-T33 Face + Neck | 40 min | €140 | WhatsApp | 15 min | 55 min | | |
| 3 | Complete Wenkbrauw- & Wimperbehandeling | Brow Shaping, Brow & Lash Tinting | 50 min | €50 | WhatsApp | 5 min | 55 min | | |
| 4 | Zachte Carboxytherapie | Gentle Carboxy Facial | 75 min | €90 | WhatsApp | 15 min | 90 min | | |
| 5 | Balansherstellende Carboxytherapie | Balancing Carboxy Facial | 75 min | €90 | WhatsApp | 15 min | 90 min | | |
| 6 | Enzymbehandeling | Enzyme Renewal Facial | 75 min | €90 | WhatsApp | 15 min | 90 min | | |
| 7 | Microneedling - Gezicht & Hals | Microneedling - Face & Neck | 75 min | €145 | WhatsApp | 15 min | 90 min | | |
| 8 | Pompoenpeeling & Verzorging | Pumpkin Renewal Facial | 60–75 min (planner rekent 75) | €90 | WhatsApp | 15 min | 90 min | | |
| 9 | Intensieve Hydratatie | Deep Hydration Facial | 100 min | €100 | WhatsApp | 15 min | 115 min | | |
| 10 | Kalmerende Verzorging bij Roodheid | Calming Facial for Redness-Prone Skin | 100 min | €100 | WhatsApp | 15 min | 115 min | | |
| 11 | Verstevigende & Revitaliserende Behandeling | Firming & Revitalising Facial | 100 min | €110 | WhatsApp | 15 min | 115 min | | |
| 12 | Anti-aging Gezichtsbehandeling & Massage | Anti-Ageing Facial & Massage | 115 min | €100 | WhatsApp | 15 min | 130 min | | |
| 13 | Verhelderende & Hydraterende Behandeling | Brightening & Hydrating Facial | 115 min | €100 | WhatsApp | 15 min | 130 min | | |
| 14 | Verstevigende Verzorging & WOW-masker | Firming Facial & WOW Mask | 115 min | €110 | WhatsApp | 15 min | 130 min | | |

Per behandeling kiest Olena:
- **Route:** direct online boeken of alleen aanvragen via WhatsApp.
- **Voorbereidingstijd:** 0–120 minuten.

Ze stelt dit zelf in onder Instellingen per behandeling en klikt op Opslaan; de markering Controleren verdwijnt dan. Daar is geen code-aanpassing of nieuwe deployment voor nodig.

Feiten die meewegen bij de keuze:
- Alles moet om 21.00 uur klaar zijn. Een online afspraak die samen met de voorbereiding langer dan 120 minuten duurt, kan daarom niet om 19.00 uur beginnen. Bij 130 minuten in totaal is 18.30 uur de laatste online begintijd.
- Online begintijden liggen op het hele en halve uur. Afspraken die Olena zelf invoert kunnen per kwartier.
- Bij de Pompoenpeeling staat op de website "60–75 min", maar de planner reserveert 75 minuten. Zet Olena de duur op 60, dan toont de website "60 min".
