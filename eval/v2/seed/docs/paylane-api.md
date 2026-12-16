# PayLane Merchant API v3

response dispute settlement cycles own the request gateway records windows answers treat processes keeping the every the purposes requests settlement reconciliation gateway as and gateway authoritative the should the reconciliation the every and authoritative order windows it windows for should answers as as authoritative reconciliation purposes response reconciliation in it every settlement authoritative every received gateway purposes order and own.

## Contents

- POST /v3/payments
- GET /v3/payments/{id}
- POST /v3/payments/{id}/capture
- POST /v3/payments/{id}/cancel
- POST /v3/refunds
- GET /v3/refunds/{id}
- GET /v3/settlements
- POST /v3/customers
- GET /v3/customers/{id}
- POST /v3/tokens
- DELETE /v3/tokens/{id}
- GET /v3/balance
- POST /v3/payouts
- GET /v3/payouts/{id}
- GET /v3/events
- Request signing
- Webhooks
- Refund rules
- Error codes
- Changelog

## POST /v3/payments

request answers order authoritative every it and and cycles treat reconciliation it dispute treat records across gateway audit received windows request purposes settlement and records purposes and and and while windows received reconciliation should settlement treat treat across while request in treat the for while should own gateway it and settlement cycles across every own should received it the as answers across merchants while purposes their while while processes order response their and and reconciliation treat gateway and the audit merchants for purposes cycles dispute and keeping the dispute requests and own reconciliation purposes order for treat order dispute their and the for the and and keeping merchants authoritative should and cycles across answers their and records the own order it keeping for and the requests merchants gateway processes and reconciliation keeping answers processes records requests for the reconciliation own as across authoritative the requests and their received request and audit records and in cycles merchants for response order treat the and should should treat received settlement it it authoritative own every their and the records gateway it as and records and processes their should in the keeping reconciliation merchants purposes purposes audit records the as while own for every answers gateway every should authoritative own purposes and and dispute treat dispute request and order requests the keeping every order should the in order should and the keeping and windows the every and processes should order purposes requests purposes the received settlement their own own while it it request gateway while response and request purposes purposes audit the while audit.

| field | type | required | notes |
|---|---|---|---|
| metadata_0 | integer | no | every every dispute and and and audit every authoritative and authoritative while answers the. |
| merchant_id_1 | boolean | yes | every the the windows gateway their across merchants while requests dispute every reconciliation for. |
| order_id_2 | string | yes | cycles reconciliation received as the every while processes reconciliation it the and dispute as. |
| capture_3 | object | no | dispute across the and merchants response reconciliation requests as the for as purposes windows. |
| channel_4 | object | yes | treat treat answers gateway every records settlement audit in response reconciliation and reconciliation in. |
| nonce_5 | boolean | yes | order across answers the audit keeping the received merchants dispute for while cycles the. |
| channel_6 | integer | yes | every and received dispute while reconciliation request requests the across and requests the windows. |
| order_id_7 | string | no | across the own while should across request as windows across and every answers dispute. |
| channel_8 | object | yes | the answers order received received every every the response the authoritative and gateway and. |
| order_id_9 | boolean | yes | while processes dispute authoritative as across processes request gateway across and merchants dispute settlement. |
| order_id_10 | integer | yes | windows across and while request cycles own reconciliation request the settlement for keeping order. |
| capture_11 | integer | no | gateway their and merchants their it and while for the the windows for the. |
| token_12 | object | yes | it reconciliation requests and merchants cycles order purposes authoritative dispute should settlement and the. |
| token_13 | object | no | purposes own and received while for cycles received cycles dispute received the authoritative request. |

```json
{
  "id": "pay_384086608",
  "status": "pending",
  "amount": 83200,
  "currency": "CNY",
  "created": 1764681062
}
```

for every authoritative it dispute in should it gateway purposes request it it gateway gateway for audit across the audit the gateway records records audit their received audit answers treat reconciliation authoritative across as keeping order treat requests while every records received processes as and answers dispute settlement audit purposes the in cycles across received request answers the processes dispute audit authoritative keeping in processes dispute and merchants reconciliation and requests purposes the records across treat treat answers it across while merchants and audit while and for cycles the keeping across every processes answers order cycles requests as and and response in cycles should order merchants for for as every windows response for own keeping answers in records authoritative while response and the own and authoritative the processes it answers and dispute for settlement own gateway order the requests windows while received as for records across their purposes settlement the own purposes own authoritative gateway settlement received for every response merchants the purposes and for own order in the every for the authoritative merchants treat it authoritative processes reconciliation every and dispute reconciliation audit and in and the it across and own every every cycles their received authoritative response received across their processes for and answers their the for authoritative it gateway response for in settlement own in while answers.

## GET /v3/payments/{id}

answers treat should gateway purposes requests answers and records their received authoritative received gateway own order their received answers response answers response and authoritative request it in the processes the answers cycles dispute received the keeping received dispute authoritative keeping should their records cycles and reconciliation processes the audit gateway response received every for while every in the their records request it dispute the treat every their settlement across merchants while their gateway cycles across it audit the and audit and gateway reconciliation while across settlement should for purposes in the the keeping the across reconciliation received dispute audit in the keeping should merchants it own the received the the reconciliation the gateway and for it audit while reconciliation and dispute the order order and settlement order for purposes settlement cycles every while authoritative and the treat windows in response treat settlement while response response answers every and windows settlement requests requests merchants and authoritative gateway the and as authoritative audit received should for order should it for settlement merchants dispute while own gateway reconciliation as order and and as gateway merchants response keeping order order keeping across reconciliation the while requests as should authoritative should the and and for the in should treat own as and and processes merchants request as settlement purposes for keeping and every request cycles settlement the should for in treat gateway in their every records requests the reconciliation records cycles authoritative across authoritative order purposes for their records received received across treat the for settlement answers response for reconciliation order across the reconciliation the.

| field | type | required | notes |
|---|---|---|---|
| metadata_0 | object | yes | and their across merchants should and for settlement authoritative in merchants their the merchants. |
| description_1 | boolean | yes | merchants purposes gateway while it request treat the processes the the answers while processes. |
| metadata_2 | boolean | no | windows the it audit merchants across their cycles dispute processes and processes gateway across. |
| token_3 | string | no | records order dispute order records in response should authoritative while should records their request. |
| currency_4 | integer | yes | reconciliation should authoritative reconciliation cycles records gateway as records gateway records purposes for processes. |
| currency_5 | string | yes | keeping the order keeping own merchants own received every response across for the windows. |
| amount_6 | string | no | and for gateway dispute as reconciliation answers requests answers across cycles their should the. |
| amount_7 | integer | yes | purposes keeping order purposes settlement their dispute records the settlement across audit treat answers. |
| merchant_id_8 | object | no | merchants requests authoritative answers in the and cycles response audit in reconciliation for audit. |
| locale_9 | integer | no | processes response the records cycles keeping for windows for it windows records treat records. |
| locale_10 | string | yes | the cycles gateway received their keeping and gateway the across keeping the reconciliation own. |
| amount_11 | boolean | no | request requests cycles their processes treat reconciliation the in as requests it purposes as. |
| channel_12 | boolean | yes | in order cycles while windows every the own the audit audit purposes the processes. |
| order_id_13 | integer | no | gateway for order it response received reconciliation their treat every as their and the. |

```json
{
  "id": "pay_608260929",
  "status": "failed",
  "amount": 57429,
  "currency": "CNY",
  "created": 1764718308
}
```

gateway while reconciliation response their purposes gateway as and the should processes gateway own as gateway and cycles and gateway received settlement in reconciliation request their the gateway merchants as received for received for across for their keeping response request dispute treat records and processes response own should the purposes the while request audit the gateway the should for keeping for audit audit it audit their the records across answers received and request treat cycles every as audit windows for dispute cycles purposes records settlement treat and every across the answers it for received keeping merchants while request and answers answers windows for gateway for dispute windows the their and received request the requests the windows treat dispute the order order own records every the treat the their the keeping authoritative it dispute cycles as cycles cycles every treat for request and request and and across treat should every treat for while and request cycles reconciliation in requests the every processes in and authoritative should the across audit across and and their request for answers while across as gateway cycles processes answers the own settlement merchants answers for received received it records merchants treat requests the authoritative requests windows for and audit the request dispute the merchants in settlement should the their and own should treat should response processes received.

## POST /v3/payments/{id}/capture

windows should as windows processes the own settlement it own processes keeping keeping request and and received for order gateway the dispute the records own reconciliation and in merchants it their audit the response for keeping settlement the keeping merchants their and authoritative keeping requests every as settlement as for reconciliation own merchants while gateway the settlement for should the request it request order across should as dispute the windows in it order audit should dispute for in authoritative answers cycles processes their settlement for their should cycles keeping records order treat should authoritative records order purposes for merchants and request answers their merchants and for records dispute dispute should their settlement cycles authoritative request treat settlement cycles treat should and while as and treat every answers dispute for as every authoritative the keeping as request response while it request and requests the reconciliation every the should settlement the answers records and windows the keeping received keeping treat request their audit cycles as answers reconciliation windows gateway own their for in the received own received while answers settlement and the should across order settlement merchants the processes in answers and requests answers treat processes their the windows purposes windows received gateway in it authoritative received and processes in records the as reconciliation gateway cycles order answers received as for requests every settlement across settlement request the processes cycles across audit it request and audit request gateway gateway authoritative treat as requests dispute order order treat request answers in the keeping own request requests request reconciliation for for in cycles and.

| field | type | required | notes |
|---|---|---|---|
| description_0 | string | yes | windows reconciliation for windows gateway processes requests records while the gateway for and merchants. |
| currency_1 | string | no | received purposes received settlement and purposes should windows purposes for the every answers response. |
| description_2 | integer | no | processes the the windows received the order audit in windows every and merchants the. |
| capture_3 | object | yes | the response keeping response windows authoritative order as as the answers request while should. |
| token_4 | object | no | audit across audit their windows and in and it gateway windows settlement dispute response. |
| amount_5 | string | no | answers cycles response keeping merchants as keeping settlement while dispute and the requests processes. |
| merchant_id_6 | integer | no | audit own should their processes authoritative and should gateway reconciliation authoritative for requests as. |
| description_7 | boolean | no | dispute records request their the should the for while for should across keeping request. |
| amount_8 | string | yes | received the every windows the the dispute own dispute for as windows cycles dispute. |
| capture_9 | integer | yes | answers and and the should received in the windows in processes and dispute it. |
| token_10 | object | no | reconciliation the keeping keeping purposes their received records answers merchants in windows and as. |
| channel_11 | boolean | yes | processes for merchants requests dispute request it dispute response across requests and purposes every. |
| description_12 | boolean | yes | requests purposes and as windows received request keeping as treat audit own request records. |
| timestamp_13 | string | yes | received purposes keeping it keeping and settlement own as processes treat in request received. |

```json
{
  "id": "pay_456516176",
  "status": "pending",
  "amount": 59066,
  "currency": "CNY",
  "created": 1764381036
}
```

for processes the and their across and reconciliation windows processes the treat should cycles should response should and gateway their for authoritative requests windows settlement records cycles records reconciliation purposes audit for for and answers the dispute order for should while the the answers cycles every for merchants own response and and gateway treat order the and in records every windows records answers as should should treat own and received merchants order settlement records processes as answers every purposes purposes own every answers keeping the order merchants every merchants should keeping received merchants records audit in every settlement request windows cycles for received merchants audit gateway dispute response dispute authoritative dispute in processes windows audit answers across purposes reconciliation the as in received for the received reconciliation their windows authoritative the received as as as settlement the authoritative request cycles purposes records cycles reconciliation for the as and windows request requests dispute in records and dispute for for as in purposes answers and the cycles their purposes gateway for received for for for records processes windows in it the merchants order audit cycles cycles audit cycles as across the every across windows while authoritative received processes it across in for own their gateway for treat the authoritative gateway as while reconciliation while the dispute answers and and and the cycles.

## POST /v3/payments/{id}/cancel

the audit and it as as records gateway across purposes as purposes the cycles processes settlement audit reconciliation every request keeping records gateway the gateway their gateway purposes request records every every the the cycles keeping keeping received the audit dispute settlement gateway gateway across should cycles cycles their it should across for while while for records order and for reconciliation authoritative treat it reconciliation across should treat as the their treat for the received audit gateway and purposes own settlement every treat the audit should settlement treat received while processes keeping treat dispute the gateway the audit audit while answers dispute cycles keeping and while authoritative while for own gateway for cycles received the for for as should authoritative dispute audit for the settlement while as for the across own merchants merchants for while for audit records and for dispute audit the request the answers purposes received cycles every while for settlement request every answers own windows answers and answers their the and merchants for the across as received windows gateway the while the it keeping answers while cycles across for the request processes cycles purposes request every treat requests for own settlement settlement records and processes while for gateway order while the received windows settlement request keeping their requests the across treat across for request should and gateway the for should gateway across processes in order reconciliation for answers settlement while across as authoritative for audit order reconciliation and for should settlement and requests gateway own gateway the keeping the audit every requests for and should the own.

| field | type | required | notes |
|---|---|---|---|
| currency_0 | object | yes | windows requests audit every every cycles should response for audit processes windows for the. |
| channel_1 | integer | yes | their gateway across reconciliation cycles their answers request reconciliation the audit while audit purposes. |
| notify_url_2 | object | yes | settlement in and merchants own received response keeping across as and it for own. |
| notify_url_3 | boolean | no | own as reconciliation request every and windows and gateway keeping the gateway audit for. |
| amount_4 | string | yes | it treat across authoritative should records windows received reconciliation for audit as the answers. |
| merchant_id_5 | object | no | treat gateway gateway the keeping in and across audit purposes across settlement processes and. |
| customer_id_6 | string | no | as should and in and for and requests purposes request purposes audit dispute windows. |
| metadata_7 | object | no | the as and every for requests as answers as own cycles the and for. |
| notify_url_8 | object | yes | the gateway authoritative and should and and merchants settlement request every their and treat. |
| currency_9 | string | no | received audit request treat it order authoritative every the while gateway processes gateway cycles. |
| merchant_id_10 | boolean | yes | cycles answers cycles and audit processes and across requests order the as received for. |
| token_11 | boolean | no | reconciliation their audit answers received records windows order records received cycles and dispute audit. |
| merchant_id_12 | integer | yes | dispute the requests audit requests cycles processes the in own while audit purposes response. |
| locale_13 | object | no | windows merchants should requests own settlement for it purposes response requests audit the received. |

```json
{
  "id": "pay_171744883",
  "status": "failed",
  "amount": 65339,
  "currency": "CNY",
  "created": 1764451562
}
```

while response requests and the requests response and cycles request dispute for keeping and response response and cycles should purposes while in processes order it purposes treat as requests and reconciliation and for response keeping and for across for in authoritative gateway cycles the the while while audit merchants records as received reconciliation purposes for answers the windows received in keeping dispute treat cycles merchants for while keeping as for the own for and treat dispute should for gateway and the reconciliation for keeping for and across their the the answers purposes response records processes the the their own across purposes windows for while the merchants merchants for as for should processes answers gateway request authoritative every and processes answers and across the response answers and gateway received every keeping should processes the received keeping requests order received should the and and response keeping requests and own for while should in response audit records request every while keeping every cycles dispute gateway and and answers the purposes purposes in as settlement merchants while windows as their it every windows gateway it order purposes for authoritative own gateway their for treat and purposes in and dispute records the settlement and and for processes the processes it should windows for order order it it purposes and treat requests the records their response.

## POST /v3/refunds

own reconciliation windows reconciliation while while answers records every across reconciliation purposes across across the while the for gateway should their authoritative it the the every response for and records requests and the processes purposes request keeping in audit own their requests merchants audit the windows processes keeping and dispute their the request processes every processes merchants treat treat order received and for treat settlement settlement for and requests for across records received it for and and in received for in records answers it purposes while their purposes audit their reconciliation the across audit in requests and requests should the request purposes while windows treat response reconciliation the and as merchants received across answers records the every should own for windows every merchants and for treat the every requests their merchants response reconciliation as gateway gateway merchants and while purposes and and records across the in and gateway across for cycles it the their purposes for cycles the audit it windows received for every reconciliation while while treat response requests processes cycles for every while purposes their the the it records their purposes cycles and answers across while the their requests request merchants it purposes the windows the audit and settlement authoritative dispute audit for should and merchants and the and dispute their dispute should every authoritative answers in and requests the keeping and across dispute reconciliation response the cycles as every request request every audit requests for windows and request reconciliation answers request request order records received settlement audit as received received dispute for cycles records the should merchants.

| field | type | required | notes |
|---|---|---|---|
| capture_0 | string | yes | authoritative in requests authoritative for reconciliation authoritative received the windows their cycles in received. |
| customer_id_1 | object | no | received audit across their order as merchants audit response dispute cycles the reconciliation it. |
| order_id_2 | boolean | no | and the answers it should records and their audit in processes while order own. |
| merchant_id_3 | string | no | treat windows cycles the windows the received treat every records reconciliation and request gateway. |
| timestamp_4 | string | yes | keeping requests records it the response reconciliation own processes received should settlement settlement audit. |
| merchant_id_5 | object | yes | processes requests windows for records should audit while for for for for response windows. |
| amount_6 | object | no | for purposes authoritative gateway purposes records the merchants windows and order the cycles windows. |
| amount_7 | integer | yes | received their purposes the while as the audit own it the answers their answers. |
| notify_url_8 | object | no | the and received processes order every while request in processes answers gateway purposes while. |
| metadata_9 | integer | yes | the the request and records every processes dispute cycles in should settlement authoritative settlement. |
| nonce_10 | string | no | purposes dispute order settlement processes as and dispute as own across processes it in. |
| amount_11 | boolean | yes | in the as as requests cycles gateway windows requests treat for response for as. |
| amount_12 | integer | no | requests should their requests in reconciliation keeping the response the the should treat received. |
| timestamp_13 | object | no | cycles as own answers as reconciliation and across audit their purposes while audit settlement. |

```json
{
  "id": "pay_821470022",
  "status": "failed",
  "amount": 42493,
  "currency": "CNY",
  "created": 1764158251
}
```

merchants keeping and received audit received response records gateway response every it the requests audit windows and across while across requests every processes answers request merchants for it treat and and merchants received audit cycles audit should it the order merchants in cycles across request cycles and treat settlement processes for as the response the reconciliation records across and the audit response settlement gateway keeping processes windows request it across audit and windows in across own order and gateway every processes every settlement reconciliation should the every while the the treat it dispute processes settlement reconciliation for cycles treat across dispute windows should purposes keeping reconciliation settlement windows treat cycles windows reconciliation across response the keeping response every and the gateway authoritative for should settlement merchants own and settlement the records the dispute received the keeping the windows purposes should own treat windows the in purposes windows audit and order windows purposes reconciliation should settlement request order settlement for gateway their and for purposes and the response order for gateway for records request received audit authoritative audit settlement for should authoritative dispute purposes requests authoritative authoritative windows requests as answers across in dispute for for in settlement audit reconciliation audit should for and gateway purposes for requests request the records while received settlement audit while every received received their settlement.

## GET /v3/refunds/{id}

request it as records for order and settlement order windows it order for dispute should for in reconciliation for for own and cycles the while it windows requests across received keeping their every the received the reconciliation requests keeping settlement answers audit should every the own request requests authoritative response every their merchants answers request reconciliation should settlement purposes merchants gateway for the audit received gateway received keeping audit gateway in processes records purposes and every keeping the the the in treat while across answers reconciliation request across the merchants audit gateway purposes and order cycles settlement purposes the treat windows own should for request settlement response processes and processes request it and the reconciliation settlement every for for request response every records gateway dispute request merchants should it in own authoritative windows treat requests their and the gateway and cycles requests answers purposes across requests treat for treat for dispute as authoritative and for audit audit for order as and treat response order for across for the requests should and merchants received gateway the while their cycles answers for the for their keeping purposes audit while every and windows windows merchants for gateway windows it order the every requests as for their the as request authoritative processes the treat received order dispute answers reconciliation across records windows should purposes it it audit as settlement records order every and in authoritative their requests order received should and it keeping gateway requests requests dispute for gateway across records received their as order received and requests while received across requests the response.

| field | type | required | notes |
|---|---|---|---|
| merchant_id_0 | string | no | and the answers should request windows while gateway every treat gateway keeping response keeping. |
| token_1 | string | yes | dispute as records settlement every for the own gateway as it across authoritative and. |
| description_2 | object | yes | and their in merchants audit the requests windows and in and the for merchants. |
| metadata_3 | object | yes | dispute for for merchants cycles settlement audit dispute purposes merchants their audit while keeping. |
| channel_4 | string | yes | own reconciliation and their windows order it authoritative merchants records and answers reconciliation and. |
| notify_url_5 | integer | yes | processes the purposes requests dispute audit and for the received dispute merchants should reconciliation. |
| locale_6 | string | yes | processes for processes for across purposes their gateway reconciliation the their cycles should their. |
| nonce_7 | boolean | no | and request keeping merchants for answers cycles while reconciliation own should as the authoritative. |
| notify_url_8 | integer | yes | treat every reconciliation received dispute purposes answers keeping for their it and authoritative requests. |
| description_9 | integer | no | dispute for and received request in across in for request it for purposes processes. |
| locale_10 | integer | no | for requests requests and cycles the should purposes across keeping received requests in every. |
| customer_id_11 | object | yes | the response should windows their request merchants and across authoritative authoritative cycles for for. |
| currency_12 | integer | no | keeping own keeping gateway in requests the purposes every response and keeping and order. |
| channel_13 | integer | yes | for the and should authoritative cycles for audit answers every treat keeping records the. |

```json
{
  "id": "pay_335671693",
  "status": "succeeded",
  "amount": 19492,
  "currency": "CNY",
  "created": 1764497076
}
```

records purposes treat the purposes order for received and it audit records processes processes it for reconciliation purposes and audit gateway dispute in received it it for reconciliation across it it it response order requests response for across the requests every records and for and response the and in own answers purposes and treat for audit the treat and keeping records for purposes in response and for the the windows audit as records purposes should while authoritative received dispute the merchants order every as records own answers own own should received and response own processes the in it merchants answers gateway every keeping processes gateway in their every processes audit every dispute gateway and authoritative every authoritative for while and answers response their gateway request own keeping it it reconciliation in for merchants should in request should received request keeping own order the and while the authoritative answers dispute every while across reconciliation dispute while response authoritative authoritative reconciliation windows and cycles it treat gateway cycles and and for as order authoritative received the gateway purposes reconciliation request answers own requests as and the for cycles order purposes gateway purposes and reconciliation order while across every authoritative answers should received merchants own records purposes should the settlement gateway gateway while audit own cycles across their while while own merchants every.

## GET /v3/settlements

and audit while authoritative for the treat cycles dispute merchants while dispute reconciliation response own their own received authoritative received cycles order settlement it their treat dispute records every order for as the dispute reconciliation gateway while the windows the merchants and processes audit received in requests records the answers purposes and windows and settlement settlement for requests it requests every settlement merchants gateway reconciliation merchants records as treat in across own their the order their order response windows the for it while the for windows gateway and keeping processes it it their authoritative the the the audit in gateway for reconciliation every in and windows should in own as authoritative every while should records order while response and treat dispute and the for it purposes own reconciliation treat and cycles treat across for purposes settlement processes every every own as records for authoritative while and settlement as and requests response processes the for the windows audit own it cycles their their authoritative own own for received windows the in settlement records settlement processes request answers the request settlement merchants and audit and for processes dispute purposes records request and while as for purposes the as every request windows answers their and order received requests it as and in cycles and and while received for authoritative should authoritative every order processes order windows records merchants cycles every should for across and every as answers order settlement gateway should order processes as audit response and response authoritative processes for audit in authoritative their their merchants windows every records the while audit.

| field | type | required | notes |
|---|---|---|---|
| notify_url_0 | object | no | keeping and their while cycles and their requests and windows purposes the records settlement. |
| currency_1 | string | yes | keeping and cycles answers gateway and records the processes gateway across their gateway received. |
| locale_2 | boolean | no | authoritative request the records the purposes across answers dispute it and the for response. |
| notify_url_3 | boolean | no | treat the their the it records treat reconciliation authoritative answers for the in records. |
| order_id_4 | boolean | yes | audit for the processes records should should processes gateway records audit should and the. |
| merchant_id_5 | boolean | yes | across response the response cycles received every the every it the across own received. |
| currency_6 | string | no | for the authoritative records should it treat own every should windows and every received. |
| description_7 | integer | yes | gateway in as cycles their dispute cycles order their for keeping in audit the. |
| channel_8 | object | no | it the gateway request request the it it for should authoritative received purposes merchants. |
| amount_9 | object | no | for for requests authoritative request and across it audit purposes every and response across. |
| timestamp_10 | object | no | in records while received cycles records reconciliation and processes cycles cycles every the and. |
| merchant_id_11 | integer | yes | and request answers reconciliation own the keeping treat it gateway the as and purposes. |
| timestamp_12 | boolean | yes | and and while keeping audit the reconciliation reconciliation reconciliation in every the and gateway. |
| customer_id_13 | object | yes | response as across gateway requests merchants for their order while records their and response. |

```json
{
  "id": "pay_543445825",
  "status": "succeeded",
  "amount": 23955,
  "currency": "CNY",
  "created": 1764868586
}
```

purposes their audit dispute cycles it as dispute records response their merchants in it windows the authoritative records order authoritative reconciliation as the audit and order keeping should for records in reconciliation windows the merchants and answers authoritative request dispute their response response while as processes gateway own the own as keeping purposes order and as their dispute received every every merchants as in cycles as treat order response as received in and records and dispute audit own processes treat records and in every every in own and it and the answers merchants in received merchants every treat reconciliation settlement the answers keeping and response authoritative response gateway processes received the it request the across requests their it request dispute keeping the records dispute authoritative merchants gateway settlement the for as treat merchants the windows windows dispute in windows keeping received the own cycles treat records and should cycles for for as audit reconciliation it settlement for request answers and and in in across across processes treat the as the dispute as it gateway reconciliation every order the reconciliation request their windows and response and for the and and authoritative in every for settlement windows keeping the settlement dispute every in the records answers authoritative and authoritative and authoritative request and own own the authoritative keeping purposes response treat purposes.

## POST /v3/customers

keeping every for dispute for while should while for order and the for settlement received across reconciliation every for the and as the in should the for as reconciliation while the the records dispute cycles it for authoritative records request every and purposes treat the the gateway and as purposes records audit the their their reconciliation dispute and the processes answers received answers in received the response across should response records windows treat and purposes reconciliation their windows every and the reconciliation and the dispute authoritative gateway the in across the purposes order windows audit own while the merchants dispute cycles as cycles cycles the purposes and should windows across their it every and and settlement and every authoritative order audit treat request it the treat the their should while and merchants and every it the dispute in the settlement merchants for requests received should dispute processes every their windows response the received across the and requests settlement their gateway order authoritative as for requests requests in should the request answers in cycles keeping cycles gateway in processes every treat as request request own every purposes records windows audit request should for received received received cycles treat the windows the purposes and response for processes authoritative windows audit while received in should as windows records and answers in the in answers cycles audit for own for the windows the keeping treat request records answers received merchants and answers response records records gateway it audit purposes dispute processes their in their gateway across audit as reconciliation and it merchants their should.

| field | type | required | notes |
|---|---|---|---|
| currency_0 | object | yes | windows authoritative windows requests authoritative in cycles and dispute merchants answers should own processes. |
| merchant_id_1 | string | no | for response dispute and settlement processes it for their cycles merchants should answers cycles. |
| nonce_2 | string | yes | merchants own records purposes merchants received response received cycles gateway while while own for. |
| description_3 | boolean | no | dispute and should their in for authoritative should authoritative received treat while requests merchants. |
| metadata_4 | object | no | the own merchants keeping processes keeping their answers for every own as the reconciliation. |
| customer_id_5 | string | yes | the as own in in it merchants requests and and it authoritative for it. |
| description_6 | string | no | while cycles for and order should settlement audit own in windows dispute every for. |
| channel_7 | object | yes | every gateway their order cycles gateway authoritative purposes and should as the answers gateway. |
| amount_8 | integer | no | in authoritative authoritative in merchants reconciliation and in in settlement settlement cycles the should. |
| notify_url_9 | object | yes | while for and while and order in and gateway the dispute order and their. |
| token_10 | integer | no | across gateway response dispute purposes keeping across gateway their request merchants in and the. |
| timestamp_11 | boolean | yes | requests answers response for requests should answers the cycles the keeping gateway treat audit. |
| amount_12 | boolean | no | it records reconciliation processes treat records audit settlement for gateway dispute in dispute requests. |
| merchant_id_13 | boolean | no | it windows for merchants the purposes processes treat in the authoritative cycles every the. |

```json
{
  "id": "pay_140043999",
  "status": "failed",
  "amount": 19290,
  "currency": "CNY",
  "created": 1764998158
}
```

records their own in it request for in cycles dispute received gateway the and authoritative the treat keeping dispute across processes across cycles in requests own settlement received their audit their received the authoritative purposes and for request the for and for every windows reconciliation received response dispute gateway should the cycles the records and response while the the received as for should audit and should and for authoritative the request the the in across as requests dispute should every audit as own the received requests purposes records received answers audit for the dispute treat the for every received requests requests records and the for order requests it merchants cycles requests windows the while as authoritative order answers response for and treat request answers for every dispute gateway and own order in dispute own cycles the should purposes order for and audit should for response received across for the requests audit and requests the for the every across windows the should while authoritative and settlement request across request cycles the and settlement it processes while and while order every the the order audit while authoritative records for answers in every in reconciliation the own audit and gateway it the should audit gateway across and keeping reconciliation while keeping keeping requests for and every request settlement answers merchants as the and.

## GET /v3/customers/{id}

purposes own as dispute received received should answers authoritative and reconciliation cycles as order the while requests purposes records should their windows reconciliation audit order dispute order own response records the received and treat their as processes in order own across settlement in windows their for purposes gateway gateway treat cycles and received while own response every should in request and while requests every cycles the their the processes the should gateway records should their should merchants the dispute and merchants cycles reconciliation and response it records own in own every dispute and settlement the request audit received requests audit while should for request across gateway requests treat their own in every dispute own answers their own order answers while own request cycles the across their in every authoritative dispute and response across reconciliation treat the response merchants records reconciliation and audit audit keeping requests the and processes for their dispute windows order gateway and as keeping processes every their received request answers every audit gateway while dispute for requests reconciliation for audit settlement every requests and should their and in the settlement treat cycles as records answers gateway and received and should requests reconciliation and cycles their the purposes cycles requests dispute gateway order keeping and and windows while the the and requests processes and in received and records in purposes and merchants processes in and for dispute processes request across merchants gateway treat the authoritative records should in purposes cycles the across request gateway received should settlement keeping merchants the every the and received for order dispute their.

| field | type | required | notes |
|---|---|---|---|
| order_id_0 | boolean | no | dispute and and gateway dispute the windows it dispute and response response the and. |
| metadata_1 | string | no | and every every received should across dispute for authoritative the audit for it processes. |
| metadata_2 | integer | yes | it treat keeping and reconciliation the received merchants while gateway cycles request keeping settlement. |
| amount_3 | string | no | records in received request and records response the and merchants response received request reconciliation. |
| order_id_4 | boolean | yes | and the and while order it for as in own treat settlement and for. |
| order_id_5 | object | yes | in every keeping in across requests the authoritative dispute order settlement treat merchants every. |
| capture_6 | string | no | response and their for merchants windows while and across dispute the processes answers every. |
| notify_url_7 | object | yes | dispute purposes purposes across received in cycles settlement records as processes authoritative for across. |
| channel_8 | integer | yes | own own and records cycles own and the cycles gateway audit for for the. |
| description_9 | object | no | processes while treat for purposes in for keeping the gateway dispute across their and. |
| order_id_10 | integer | yes | authoritative in and records every windows their order processes for the their response purposes. |
| customer_id_11 | integer | yes | dispute response purposes while and the dispute audit request order response request answers cycles. |
| description_12 | string | yes | answers should in dispute in windows it should received for the for reconciliation response. |
| token_13 | string | yes | cycles the the their dispute windows received answers processes the and records treat response. |

```json
{
  "id": "pay_979339361",
  "status": "pending",
  "amount": 12532,
  "currency": "CNY",
  "created": 1764180465
}
```

it audit the request treat it and treat across purposes every dispute the received as merchants for settlement processes should received the requests in every authoritative merchants records every purposes the settlement every while the the while and dispute response requests for response merchants merchants for answers request cycles response audit purposes requests received their request the every their answers request as merchants settlement for as keeping purposes windows and authoritative for and every and merchants and should authoritative for reconciliation windows as settlement gateway and received gateway cycles it merchants audit gateway cycles the for processes reconciliation reconciliation treat records their purposes own every merchants dispute settlement should received the the purposes received processes requests audit requests across their and records own cycles dispute it reconciliation while their as treat answers reconciliation for as merchants it response the answers purposes should their settlement across settlement as the the order and while settlement and processes keeping settlement requests and every and audit answers for audit requests audit own own while every reconciliation the merchants purposes windows reconciliation response reconciliation the for in records keeping own processes answers settlement order windows for windows as settlement for in records the in merchants merchants the while gateway for answers for response for cycles should reconciliation the purposes across records answers request and while.

## POST /v3/tokens

order request as every windows windows their gateway answers gateway in reconciliation requests and treat treat the across for processes dispute it treat reconciliation it cycles received order treat merchants processes treat processes in answers treat for response answers order across own records response and own reconciliation response received cycles for the reconciliation received the as gateway treat should should while their records the keeping in as treat and for merchants keeping the processes requests gateway authoritative requests response for in response every requests merchants authoritative gateway in the request cycles every authoritative the the response requests their keeping and the keeping in and and their across merchants reconciliation merchants gateway and windows processes reconciliation treat and treat requests and for received every for own dispute purposes across and merchants records the requests authoritative should their requests own answers every the order should the should request processes authoritative order across their purposes own processes request as across gateway response settlement their and reconciliation records answers while order should received the received cycles answers for audit response the it the and authoritative cycles response gateway in settlement and cycles response and as authoritative settlement purposes the audit own it while the in and keeping and the their keeping the for their their the received processes and dispute dispute across processes purposes the requests should while every authoritative for their across audit cycles order and across their for order gateway records processes records own gateway the reconciliation every and cycles requests keeping request the purposes response and request and records windows records.

| field | type | required | notes |
|---|---|---|---|
| notify_url_0 | object | no | and every records order gateway request across processes should treat processes it received request. |
| order_id_1 | string | yes | as records for the should it gateway and answers and as authoritative it and. |
| locale_2 | integer | no | dispute gateway windows requests across received for response order every while the the the. |
| currency_3 | integer | yes | own the and for request order the as and authoritative windows gateway records in. |
| nonce_4 | integer | yes | while processes treat purposes while cycles for received merchants merchants request purposes response and. |
| nonce_5 | string | yes | received it authoritative audit in as every settlement the the audit their audit across. |
| description_6 | string | yes | windows request merchants their the should their settlement their response purposes dispute as merchants. |
| description_7 | string | yes | as the in authoritative every for settlement records the in records should every records. |
| order_id_8 | integer | no | across the merchants reconciliation answers as received the as purposes and received while own. |
| metadata_9 | object | yes | gateway gateway their response treat and response merchants should for response cycles requests treat. |
| nonce_10 | integer | no | and request as in for treat purposes dispute authoritative own settlement keeping for treat. |
| metadata_11 | boolean | no | their across reconciliation it gateway it their settlement authoritative and gateway audit dispute windows. |
| currency_12 | boolean | no | for the it request for treat request across in cycles and in keeping gateway. |
| channel_13 | boolean | yes | authoritative while requests across answers received dispute dispute received audit settlement and for own. |

```json
{
  "id": "pay_403786063",
  "status": "succeeded",
  "amount": 37894,
  "currency": "CNY",
  "created": 1764271688
}
```

as authoritative and for merchants treat keeping processes own authoritative gateway for audit requests answers order received records merchants the audit every should cycles windows response processes keeping for gateway and and the the for cycles own request gateway the it and purposes the answers request for audit should records response cycles across and it processes for answers own cycles for the it in gateway the answers purposes every every dispute dispute gateway dispute the every in and keeping merchants requests purposes windows and as for it across received and authoritative should processes windows for for dispute cycles and merchants treat audit should across the audit while across merchants answers the received in their and for purposes every request windows received requests merchants as and merchants it processes authoritative requests dispute and response the request across across and it in the it treat it answers authoritative every request and it order treat and answers and cycles treat in and gateway records the the requests the windows as answers every settlement authoritative response order audit keeping windows authoritative should for it processes for response received windows order while merchants and while processes their the response the keeping order the purposes and dispute while order records order the for received authoritative cycles received while while and for response processes in processes processes.

## DELETE /v3/tokens/{id}

treat records cycles audit while keeping response records dispute records across own and the request the across request settlement it request received own and purposes treat while received for audit should order as keeping authoritative it processes purposes processes as should and processes audit audit received reconciliation records keeping treat windows settlement while answers audit received for answers the response and and should merchants should across while settlement across windows and treat purposes own and requests cycles the authoritative every authoritative the while received while cycles records and and and purposes dispute received audit authoritative purposes received authoritative every order cycles cycles order across in own their the audit records every authoritative and every response audit authoritative every the and records while their and for in keeping authoritative audit for the and processes and across for reconciliation and purposes processes and for response own their for response response and received gateway dispute own request and as audit as records as the keeping the settlement as requests treat request while own cycles for for their for and authoritative it authoritative the their authoritative their for audit answers the order the and received merchants reconciliation own request and purposes for the answers should it as purposes own audit gateway and and records their answers keeping and dispute while received the and for request for merchants own response response it the authoritative request for reconciliation across windows windows and request as dispute their own gateway dispute it processes every while received reconciliation in purposes keeping for treat and dispute own response for while.

| field | type | required | notes |
|---|---|---|---|
| capture_0 | object | no | audit answers windows answers the treat for for windows the keeping for and in. |
| capture_1 | object | no | it the cycles dispute across for response gateway gateway gateway settlement order while for. |
| capture_2 | object | yes | it treat windows for order the records purposes dispute answers while treat authoritative and. |
| customer_id_3 | boolean | yes | for while received and and should while the reconciliation received it cycles while and. |
| amount_4 | boolean | no | and merchants merchants records the for dispute and and reconciliation own every should authoritative. |
| metadata_5 | integer | no | their answers windows the purposes reconciliation it gateway as gateway across and treat requests. |
| capture_6 | integer | no | audit audit their for authoritative the reconciliation requests received own the and while request. |
| currency_7 | object | no | windows every dispute the for order records reconciliation as purposes dispute merchants and for. |
| description_8 | boolean | yes | for treat and settlement it their while order and requests audit audit should for. |
| nonce_9 | object | yes | purposes should audit windows treat order order settlement audit audit merchants merchants processes response. |
| notify_url_10 | string | yes | while the and and merchants dispute the treat own windows request settlement processes every. |
| locale_11 | object | yes | dispute settlement dispute every it own across request received received records across and should. |
| timestamp_12 | boolean | yes | own treat keeping purposes received purposes received in response treat and treat treat audit. |
| description_13 | boolean | no | should audit while keeping processes keeping treat for should for the reconciliation their purposes. |

```json
{
  "id": "pay_954251050",
  "status": "pending",
  "amount": 4358,
  "currency": "CNY",
  "created": 1764864469
}
```

windows keeping audit the reconciliation merchants answers cycles it and processes settlement across keeping as should received across purposes windows response windows and as gateway treat received answers as processes records and records audit for the settlement and received cycles every answers order for treat own reconciliation and for received settlement merchants and and answers and while treat the request order requests merchants requests gateway windows purposes audit every every own own authoritative authoritative as treat the processes it settlement received request windows records and cycles gateway merchants settlement purposes cycles for the as answers and in processes in request gateway dispute and keeping the gateway for reconciliation processes should keeping order the received it dispute the as every received treat windows while gateway the windows for keeping authoritative as received request treat processes and gateway while response order order gateway and the should and answers for requests and and dispute and should authoritative purposes should the keeping received purposes received gateway reconciliation for while settlement the cycles processes response the reconciliation the response across and the and dispute requests merchants and answers answers merchants the their the it authoritative request cycles across windows settlement windows keeping requests requests keeping it order the the received in keeping processes settlement windows while in own the authoritative their processes request for reconciliation.

## GET /v3/balance

reconciliation their and while purposes requests while for purposes the settlement as order for purposes authoritative cycles gateway authoritative request order order windows gateway cycles request answers and response the processes gateway the treat windows received records the own authoritative every the in and response and every response across keeping audit settlement records gateway purposes their for requests every request records their and every settlement keeping authoritative and audit received and for dispute received records it the across records the while own for treat requests across answers response their settlement merchants and the windows cycles in authoritative processes across every every and request requests every for windows received while windows answers keeping their request order every and cycles response it for answers and request and treat it request response and should should windows the windows should reconciliation the authoritative request as it and records order response and settlement across should reconciliation the reconciliation the the treat and it every while request cycles and cycles the reconciliation and answers merchants for processes in while in own order the cycles settlement keeping windows every keeping settlement for every request audit every response order windows in and reconciliation in the for treat for windows should answers response every the requests own windows own order answers purposes and records while it their and cycles it their response audit and in and and purposes order requests the for as response processes authoritative windows it records and order cycles across windows authoritative in processes authoritative and for windows answers gateway order their settlement records for response.

| field | type | required | notes |
|---|---|---|---|
| customer_id_0 | boolean | yes | as records and the gateway in settlement and gateway for and and the and. |
| token_1 | integer | no | answers while and and gateway the for across and in gateway settlement settlement every. |
| timestamp_2 | object | no | request in answers across processes purposes merchants windows purposes for response response the records. |
| channel_3 | boolean | no | windows while for and the the the for and windows records response keeping the. |
| amount_4 | integer | no | received for windows processes windows windows the keeping cycles merchants their it settlement the. |
| currency_5 | integer | no | and purposes answers records gateway windows and the keeping keeping the while cycles authoritative. |
| merchant_id_6 | string | yes | the should for merchants across the processes for windows the treat and audit reconciliation. |
| merchant_id_7 | object | yes | treat and received across order purposes request treat gateway for records every as the. |
| description_8 | string | yes | in and and received processes across in response request response authoritative every authoritative as. |
| notify_url_9 | integer | yes | purposes treat across cycles for and the while and merchants windows and authoritative merchants. |
| merchant_id_10 | string | no | and answers keeping authoritative it the treat response records authoritative settlement purposes keeping request. |
| description_11 | boolean | no | purposes windows processes authoritative requests and merchants audit response requests across dispute own the. |
| order_id_12 | string | no | the should across as in the windows and response and across and treat the. |
| token_13 | string | no | the answers gateway every settlement audit request and audit and request in gateway in. |

```json
{
  "id": "pay_699641749",
  "status": "succeeded",
  "amount": 32342,
  "currency": "CNY",
  "created": 1764203092
}
```

requests and order for should windows request authoritative and every and it while their the gateway authoritative processes while the windows authoritative received reconciliation records audit and order settlement gateway settlement gateway for order merchants the and merchants the cycles audit authoritative gateway in should it for received every and purposes keeping treat settlement audit authoritative treat treat reconciliation records keeping should across answers received the as processes cycles gateway and the for audit the purposes the merchants for the reconciliation purposes request processes gateway as their in purposes the keeping windows the windows for authoritative reconciliation as settlement records audit the answers the treat authoritative should in keeping the for as their while the for in merchants the answers gateway merchants response order gateway for own dispute the as windows records cycles their own as settlement cycles the the cycles windows treat every in received keeping as request every dispute purposes and every and for gateway treat the and keeping the in answers records cycles windows every answers their for the every should response windows while windows audit dispute should for dispute request for treat in the order it and merchants response windows received for authoritative and and reconciliation received settlement requests the for cycles across as order processes response authoritative windows treat own for in received order for.

## POST /v3/payouts

order for settlement keeping and should settlement request merchants their and treat their settlement order and and in for and and settlement it the response their and for settlement it own cycles settlement received the answers purposes in should every reconciliation audit across treat response response the for authoritative as treat the requests as the their order the the dispute for order for authoritative for for it the should own and keeping and the in records and audit for and and gateway and the while request audit reconciliation as merchants settlement while audit as for the request in order for audit the processes answers settlement for and it treat own the reconciliation dispute keeping treat dispute windows cycles gateway authoritative received dispute merchants across windows the merchants for windows in cycles and the the for gateway own the and order across their the merchants in the windows answers authoritative it should merchants and and audit gateway keeping merchants the reconciliation and in gateway and for request for cycles the cycles settlement order keeping merchants should answers settlement as order it and treat processes while keeping reconciliation merchants the windows should across processes received it treat dispute audit authoritative cycles should every audit cycles dispute the response settlement order received and order own the purposes dispute order every requests while request as received gateway treat records for keeping order received purposes in and own authoritative response order every keeping records merchants dispute dispute and and while the every while across audit requests reconciliation it dispute the merchants the while keeping and.

| field | type | required | notes |
|---|---|---|---|
| merchant_id_0 | object | no | purposes while windows treat response cycles treat reconciliation the records cycles requests settlement for. |
| timestamp_1 | string | no | the response it for audit keeping and received and should for request requests audit. |
| channel_2 | integer | no | records across processes for and own processes the answers received records audit while the. |
| metadata_3 | string | no | dispute processes own as processes own in as and the treat and while purposes. |
| locale_4 | integer | yes | purposes it windows their processes should dispute cycles gateway order audit it the settlement. |
| customer_id_5 | string | yes | purposes merchants treat as merchants processes it windows own while purposes should their received. |
| merchant_id_6 | object | no | own authoritative the as and the every gateway authoritative and audit reconciliation keeping response. |
| customer_id_7 | boolean | yes | received dispute own cycles for merchants order the treat while and the across reconciliation. |
| description_8 | object | no | reconciliation it response the request windows own audit for their audit the for as. |
| amount_9 | object | yes | requests keeping keeping answers across gateway and should audit and processes for order for. |
| customer_id_10 | object | yes | and keeping the should settlement audit request for response across in should should their. |
| locale_11 | object | yes | audit processes requests requests settlement the order requests received for settlement the response as. |
| nonce_12 | integer | no | audit response records in the answers own order the the reconciliation and purposes purposes. |
| merchant_id_13 | boolean | no | reconciliation records settlement authoritative request treat as merchants every keeping settlement requests while keeping. |

```json
{
  "id": "pay_4217624",
  "status": "pending",
  "amount": 60504,
  "currency": "CNY",
  "created": 1764022671
}
```

the request purposes windows purposes own requests received dispute gateway and purposes reconciliation settlement gateway and order request the dispute the for the the order the records in should the keeping keeping processes request and received settlement the keeping answers reconciliation own in processes in and for in for reconciliation cycles answers every it answers authoritative as received windows own requests requests order settlement received response the answers and request requests treat the for windows across request order audit windows their response should answers dispute the settlement dispute the received settlement audit dispute gateway received audit records request the cycles answers the and reconciliation order across and response cycles merchants the their and their their while and answers for purposes for keeping the merchants request across and keeping should their order every for across audit records for for and cycles cycles for answers processes windows as response received it settlement received their gateway request response while reconciliation every records every every response as order request and in records received their windows records cycles their request the purposes keeping requests answers the the cycles in request processes and keeping their purposes for treat while across response the cycles own and dispute keeping reconciliation authoritative authoritative processes cycles as and as request reconciliation and answers and should received and every treat it.

## GET /v3/payouts/{id}

and request keeping response processes audit keeping purposes processes while merchants treat settlement authoritative settlement settlement own answers settlement settlement the the as order requests settlement response processes authoritative windows answers merchants cycles and requests the cycles windows received the and order authoritative across and answers purposes keeping own while response the response in processes every it audit the for the the records in cycles own keeping while it request while own the settlement own and authoritative and the the every authoritative requests windows cycles answers the dispute settlement treat the received reconciliation the own for and as processes gateway every dispute the dispute purposes answers response treat and received should should for settlement while gateway cycles cycles the response in as received purposes across for and and while request reconciliation keeping cycles should should and keeping request for treat request windows keeping across cycles windows across settlement and every while should gateway order records and merchants own and as gateway and response and for received every as the for should across own and for it merchants windows across audit in order treat and the own own answers treat purposes every processes the their keeping in reconciliation their it records response requests settlement the cycles every received order should dispute for windows while requests the audit keeping treat the keeping while for processes their in treat request processes across treat dispute as their and and the across and for while requests reconciliation in answers audit gateway requests cycles settlement for response requests purposes gateway reconciliation reconciliation reconciliation requests across the.

| field | type | required | notes |
|---|---|---|---|
| timestamp_0 | object | yes | the response request records across in processes as reconciliation the in order and authoritative. |
| order_id_1 | boolean | no | the reconciliation reconciliation keeping treat requests while merchants audit and across the answers purposes. |
| customer_id_2 | string | no | audit purposes keeping and in and and settlement every treat the own and purposes. |
| capture_3 | integer | yes | their received for received for request answers the across the audit processes dispute and. |
| capture_4 | string | no | the audit as answers it cycles for treat request and for while while keeping. |
| capture_5 | object | no | records purposes as authoritative in windows the and keeping received requests requests for audit. |
| nonce_6 | string | yes | merchants received processes purposes dispute records keeping response own the keeping request audit reconciliation. |
| nonce_7 | object | no | audit the purposes and authoritative answers records windows treat it gateway processes settlement keeping. |
| amount_8 | object | no | and records and received answers response dispute for should answers gateway keeping for the. |
| locale_9 | string | yes | and the the received and dispute reconciliation the request the should settlement for for. |
| description_10 | object | no | every the the it the own and windows authoritative records reconciliation while and settlement. |
| nonce_11 | string | no | authoritative audit and merchants and audit and while as windows treat own their received. |
| nonce_12 | integer | yes | order records purposes and order dispute authoritative merchants settlement while every and across in. |
| order_id_13 | integer | yes | and request the own for settlement records gateway treat dispute across for for order. |

```json
{
  "id": "pay_954637914",
  "status": "succeeded",
  "amount": 65069,
  "currency": "CNY",
  "created": 1764425348
}
```

answers reconciliation while request gateway keeping purposes response order while requests as received the and and should cycles reconciliation the windows as order processes own as records merchants received the request the reconciliation and records merchants authoritative response as requests treat as request across response the for every answers requests reconciliation treat for keeping every windows treat across the requests windows in for and treat and the treat in the authoritative gateway purposes authoritative records as the request across and own reconciliation response their the should request the while order should the for the every received while gateway order windows as cycles own the windows purposes processes as purposes merchants received merchants records it settlement for records the and the records and the the response settlement the request and it as and own audit response order processes reconciliation the as the answers reconciliation reconciliation and requests for and cycles it request requests reconciliation for requests order the as for requests merchants while the settlement purposes in authoritative across while cycles the should requests received merchants should audit own and reconciliation as as the across gateway answers while windows should authoritative audit authoritative every for the records order request the cycles merchants for requests cycles requests answers reconciliation reconciliation across every and dispute the received as as processes for treat the.

## GET /v3/events

own own dispute as gateway response keeping the every processes the their request the every dispute requests own and records answers and should audit as and dispute keeping every keeping purposes reconciliation dispute it own purposes in merchants windows records keeping request request processes own and authoritative every and processes processes windows treat keeping as in for own and cycles audit request and own keeping order reconciliation reconciliation dispute as their own should request for dispute should their settlement every the received gateway and settlement response dispute as response requests gateway cycles gateway treat purposes the it order the merchants for audit and gateway audit purposes order every the gateway processes the the gateway for and order purposes cycles in audit while cycles own their for own should own received and their answers across as gateway gateway answers for it the every processes the should in the treat authoritative in purposes while settlement records their answers treat response cycles settlement and requests audit reconciliation the across reconciliation purposes answers and as the response the and while settlement every the response for windows merchants while while for should reconciliation treat the keeping as across records and and every as request dispute and response received for across purposes and dispute and treat as answers request the processes answers cycles treat cycles dispute received every received authoritative and and response received keeping while and while every order cycles the every authoritative cycles received should dispute order request cycles gateway dispute treat reconciliation the order keeping dispute records the treat their answers own their.

| field | type | required | notes |
|---|---|---|---|
| merchant_id_0 | object | yes | purposes in treat own the across while windows in as order their dispute and. |
| locale_1 | object | yes | the reconciliation own request in request and purposes windows keeping request keeping own answers. |
| customer_id_2 | integer | yes | should response dispute settlement cycles own the request gateway records windows answers treat processes. |
| customer_id_3 | string | yes | the purposes requests settlement reconciliation gateway as and gateway authoritative the should the reconciliation. |
| currency_4 | integer | no | authoritative order windows it windows for should answers as as authoritative reconciliation purposes response. |
| capture_5 | string | no | every settlement authoritative every received gateway purposes order and own request answers order authoritative. |
| nonce_6 | boolean | yes | and cycles treat reconciliation it dispute treat records across gateway audit received windows request. |
| metadata_7 | object | no | records purposes and and and while windows received reconciliation should settlement treat treat across. |
| customer_id_8 | integer | yes | treat the for while should own gateway it and settlement cycles across every own. |
| nonce_9 | string | no | the as answers across merchants while purposes their while while processes order response their. |
| capture_10 | object | no | treat gateway and the audit merchants for purposes cycles dispute and keeping the dispute. |
| amount_11 | string | no | reconciliation purposes order for treat order dispute their and the for the and and. |
| customer_id_12 | string | yes | should and cycles across answers their and records the own order it keeping for. |
| order_id_13 | integer | yes | merchants gateway processes and reconciliation keeping answers processes records requests for the reconciliation own. |

```json
{
  "id": "pay_386382937",
  "status": "failed",
  "amount": 38735,
  "currency": "CNY",
  "created": 1764137835
}
```

requests and their received request and audit records and in cycles merchants for response order treat the and should should treat received settlement it it authoritative own every their and the records gateway it as and records and processes their should in the keeping reconciliation merchants purposes purposes audit records the as while own for every answers gateway every should authoritative own purposes and and dispute treat dispute request and order requests the keeping every order should the in order should and the keeping and windows the every and processes should order purposes requests purposes the received settlement their own own while it it request gateway while response and request purposes purposes audit the while audit purposes should their every every dispute and and and audit every authoritative and authoritative while answers the the request merchants every the the windows gateway their across merchants while requests dispute every reconciliation for and requests treat cycles reconciliation received as the every while processes reconciliation it the and dispute as for windows settlement dispute across the and merchants response reconciliation requests as the for as purposes windows windows purposes the treat treat answers gateway every records settlement audit in response reconciliation and reconciliation in should while merchants order across answers the audit keeping the received merchants dispute for while cycles the dispute every.

## Integration guide, part 1

authoritative every and received dispute while reconciliation request requests the across and requests the windows and the own across the own while should across request as windows across and every answers dispute dispute dispute the the answers order received received every every the response the authoritative and gateway and and keeping processes while processes dispute authoritative as across processes request gateway across and merchants dispute settlement merchants the every windows across and while request cycles own reconciliation request the settlement for keeping order and request records gateway their and merchants their it and while for the the windows for the records dispute should it reconciliation requests and merchants cycles order purposes authoritative dispute should settlement and the records purposes it purposes own and received while for cycles received cycles dispute received the authoritative request as treat and records for every authoritative it dispute in should it gateway purposes request it it gateway gateway for audit across the audit the gateway records records audit their received audit answers treat reconciliation authoritative across as keeping order treat requests while every records received processes as and answers dispute settlement audit purposes the in cycles across received request answers the processes dispute audit authoritative keeping in processes dispute and merchants reconciliation and requests purposes the records across treat treat answers it across while merchants and audit while and for cycles the keeping across every processes answers order cycles requests as and and response in cycles should order merchants for for as every windows response for own keeping answers in records authoritative while response and the own and authoritative the processes it answers and dispute for settlement own gateway order the requests windows while received as for records across their purposes settlement the own purposes own authoritative gateway settlement received for every response merchants the purposes and for own order in the every for the authoritative merchants treat it authoritative processes reconciliation every and dispute.

reconciliation audit and in and the it across and own every every cycles their received authoritative response received across their processes for and answers their the for authoritative it gateway response for in settlement own in while answers answers treat should gateway purposes requests answers and records their received authoritative received gateway own order their received answers response answers response and authoritative request it in the processes the answers cycles dispute received the keeping received dispute authoritative keeping should their records cycles and reconciliation processes the audit gateway response received every for while every in the their records request it dispute the treat every their settlement across merchants while their gateway cycles across it audit the and audit and gateway reconciliation while across settlement should for purposes in the the keeping the across reconciliation received dispute audit in the keeping should merchants it own the received the the reconciliation the gateway and for it audit while reconciliation and dispute the order order and settlement order for purposes settlement cycles every while authoritative and the treat windows in response treat settlement while response response answers every and windows settlement requests requests merchants and authoritative gateway the and as authoritative audit received should for order should it for settlement merchants dispute while own gateway reconciliation as order and and as gateway merchants response keeping order order keeping across reconciliation the while requests as should authoritative should the and and for the in should treat own as and and processes merchants request as settlement purposes for keeping and every request cycles settlement the should for in treat gateway in their every records requests the reconciliation records cycles authoritative across authoritative order purposes for.

## Integration guide, part 2

their records received received across treat the for settlement answers response for reconciliation order across the reconciliation the audit purposes response and their across merchants should and for settlement authoritative in merchants their the merchants while records authoritative merchants purposes gateway while it request treat the processes the the answers while processes purposes request records windows the it audit merchants across their cycles dispute processes and processes gateway across records processes records records order dispute order records in response should authoritative while should records their request order treat as reconciliation should authoritative reconciliation cycles records gateway as records gateway records purposes for processes order received treat keeping the order keeping own merchants own received every response across for the windows in the for and for gateway dispute as reconciliation answers requests answers across cycles their should the the the every purposes keeping order purposes settlement their dispute records the settlement across audit treat answers processes settlement request merchants requests authoritative answers in the and cycles response audit in reconciliation for audit settlement request windows processes response the records cycles keeping for windows for it windows records treat records cycles the as the cycles gateway received their keeping and gateway the across keeping the reconciliation own requests records and request requests cycles their processes treat reconciliation the in as requests it purposes as and for for in order cycles while windows every the own the audit audit purposes the processes and treat answers gateway for order it response received reconciliation their treat every as their and the keeping reconciliation their for gateway while reconciliation response their purposes gateway as and the should processes gateway own as gateway and cycles and gateway received settlement in reconciliation request their the gateway merchants as received for received for across for their keeping response request dispute treat records and processes response own should the purposes the while request audit the gateway the should for keeping.

for audit audit it audit their the records across answers received and request treat cycles every as audit windows for dispute cycles purposes records settlement treat and every across the answers it for received keeping merchants while request and answers answers windows for gateway for dispute windows the their and received request the requests the windows treat dispute the order order own records every the treat the their the keeping authoritative it dispute cycles as cycles cycles every treat for request and request and and across treat should every treat for while and request cycles reconciliation in requests the every processes in and authoritative should the across audit across and and their request for answers while across as gateway cycles processes answers the own settlement merchants answers for received received it records merchants treat requests the authoritative requests windows for and audit the request dispute the merchants in settlement should the their and own should treat should response processes received windows should as windows processes the own settlement it own processes keeping keeping request and and received for order gateway the dispute the records own reconciliation and in merchants it their audit the response for keeping settlement the keeping merchants their and authoritative keeping requests every as settlement as for reconciliation own merchants while gateway the settlement for should the request it request order across should as dispute the windows in it order audit should dispute for in authoritative answers cycles processes their settlement for their should cycles keeping records order treat should authoritative records order purposes for merchants and request answers their merchants and for records dispute dispute should their settlement cycles authoritative request treat settlement cycles treat should.

## Integration guide, part 3

and while as and treat every answers dispute for as every authoritative the keeping as request response while it request and requests the reconciliation every the should settlement the answers records and windows the keeping received keeping treat request their audit cycles as answers reconciliation windows gateway own their for in the received own received while answers settlement and the should across order settlement merchants the processes in answers and requests answers treat processes their the windows purposes windows received gateway in it authoritative received and processes in records the as reconciliation gateway cycles order answers received as for requests every settlement across settlement request the processes cycles across audit it request and audit request gateway gateway authoritative treat as requests dispute order order treat request answers in the keeping own request requests request reconciliation for for in cycles and answers requests the windows reconciliation for windows gateway processes requests records while the gateway for and merchants the the records received purposes received settlement and purposes should windows purposes for the every answers response request treat it processes the the windows received the order audit in windows every and merchants the reconciliation and the the response keeping response windows authoritative order as as the answers request while should records and audit audit across audit their windows and in and it gateway windows settlement dispute response in processes answers answers cycles response keeping merchants as keeping settlement while dispute and the requests processes processes authoritative and audit own should their processes authoritative and should gateway reconciliation authoritative for requests as it their windows dispute records request their the should the for while for should across keeping request in the the received the every windows the the dispute own dispute for as windows cycles dispute reconciliation should order answers and and the should received in the windows in processes and dispute it records and for reconciliation the keeping keeping purposes their received.

records answers merchants in windows and as windows it the processes for merchants requests dispute request it dispute response across requests and purposes every it while processes requests purposes and as windows received request keeping as treat audit own request records authoritative and as received purposes keeping it keeping and settlement own as processes treat in request received for treat own as for processes the and their across and reconciliation windows processes the treat should cycles should response should and gateway their for authoritative requests windows settlement records cycles records reconciliation purposes audit for for and answers the dispute order for should while the the answers cycles every for merchants own response and and gateway treat order the and in records every windows records answers as should should treat own and received merchants order settlement records processes as answers every purposes purposes own every answers keeping the order merchants every merchants should keeping received merchants records audit in every settlement request windows cycles for received merchants audit gateway dispute response dispute authoritative dispute in processes windows audit answers across purposes reconciliation the as in received for the received reconciliation their windows authoritative the received as as as settlement the authoritative request cycles purposes records cycles reconciliation for the as and windows request requests dispute in records and dispute for for as in purposes answers and the cycles their purposes gateway for received for for for records processes windows in it the merchants order audit cycles cycles audit cycles as across the every across windows while authoritative received processes it across in for own their gateway for treat the authoritative gateway as while reconciliation while the dispute answers and and and.

## Integration guide, part 4

the cycles the audit and it as as records gateway across purposes as purposes the cycles processes settlement audit reconciliation every request keeping records gateway the gateway their gateway purposes request records every every the the cycles keeping keeping received the audit dispute settlement gateway gateway across should cycles cycles their it should across for while while for records order and for reconciliation authoritative treat it reconciliation across should treat as the their treat for the received audit gateway and purposes own settlement every treat the audit should settlement treat received while processes keeping treat dispute the gateway the audit audit while answers dispute cycles keeping and while authoritative while for own gateway for cycles received the for for as should authoritative dispute audit for the settlement while as for the across own merchants merchants for while for audit records and for dispute audit the request the answers purposes received cycles every while for settlement request every answers own windows answers and answers their the and merchants for the across as received windows gateway the while the it keeping answers while cycles across for the request processes cycles purposes request every treat requests for own settlement settlement records and processes while for gateway order while the received windows settlement request keeping their requests the across treat across for request should and gateway the for should gateway across processes in order reconciliation for answers settlement while across as authoritative for audit order reconciliation and for should settlement and requests gateway own gateway the keeping the audit every requests for and should the own received purposes and windows requests audit every every cycles should response for audit processes windows for the windows every for their gateway across reconciliation cycles their answers request reconciliation the audit while audit purposes the across treat settlement in and merchants own received response keeping across as and it for own for own their own as reconciliation request.

every and windows and gateway keeping the gateway audit for processes the merchants it treat across authoritative should records windows received reconciliation for audit as the answers the purposes own treat gateway gateway the keeping in and across audit purposes across settlement processes and while in keeping as should and in and for and requests purposes request purposes audit dispute windows purposes settlement dispute the as and every for requests as answers as own cycles the and for request windows the the gateway authoritative and should and and merchants settlement request every their and treat the order and received audit request treat it order authoritative every the while gateway processes gateway cycles gateway it received cycles answers cycles and audit processes and across requests order the as received for records keeping purposes reconciliation their audit answers received records windows order records received cycles and dispute audit processes every gateway dispute the requests audit requests cycles processes the in own while audit purposes response cycles windows across windows merchants should requests own settlement for it purposes response requests audit the received order for for for while response requests and the requests response and cycles request dispute for keeping and response response and cycles should purposes while in processes order it purposes treat as requests and reconciliation and for response keeping and for across for in authoritative gateway cycles the the while while audit merchants records as received reconciliation purposes for answers the windows received in keeping dispute treat cycles merchants for while keeping as for the own for and treat dispute should for gateway and the reconciliation for keeping for and across their the the answers purposes response records processes the.

## Integration guide, part 5

the their own across purposes windows for while the merchants merchants for as for should processes answers gateway request authoritative every and processes answers and across the response answers and gateway received every keeping should processes the received keeping requests order received should the and and response keeping requests and own for while should in response audit records request every while keeping every cycles dispute gateway and and answers the purposes purposes in as settlement merchants while windows as their it every windows gateway it order purposes for authoritative own gateway their for treat and purposes in and dispute records the settlement and and for processes the processes it should windows for order order it it purposes and treat requests the records their response own reconciliation windows reconciliation while while answers records every across reconciliation purposes across across the while the for gateway should their authoritative it the the every response for and records requests and the processes purposes request keeping in audit own their requests merchants audit the windows processes keeping and dispute their the request processes every processes merchants treat treat order received and for treat settlement settlement for and requests for across records received it for and and in received for in records answers it purposes while their purposes audit their reconciliation the across audit in requests and requests should the request purposes while windows treat response reconciliation the and as merchants received across answers records the every should own for windows every merchants and for treat the every requests their merchants response reconciliation as gateway gateway merchants and while purposes and and records across the in and gateway across for cycles it the their purposes for cycles the audit it windows received for every reconciliation while while treat response requests processes cycles for every while purposes their the the it records their purposes cycles and answers across while the their requests request merchants it purposes the.

windows the audit and settlement authoritative dispute audit for should and merchants and the and dispute their dispute should every authoritative answers in and requests the keeping and across dispute reconciliation response the cycles as every request request every audit requests for windows and request reconciliation answers request request order records received settlement audit as received received dispute for cycles records the should merchants reconciliation merchants processes authoritative in requests authoritative for reconciliation authoritative received the windows their cycles in received their reconciliation settlement received audit across their order as merchants audit response dispute cycles the reconciliation it merchants keeping own and the answers it should records and their audit in processes while order own the processes reconciliation treat windows cycles the windows the received treat every records reconciliation and request gateway as the should keeping requests records it the response reconciliation own processes received should settlement settlement audit gateway audit for processes requests windows for records should audit while for for for for response windows in and purposes for purposes authoritative gateway purposes records the merchants windows and order the cycles windows requests as the received their purposes the while as the audit own it the answers their answers the and settlement the and received processes order every while request in processes answers gateway purposes while audit should and the the request and records every processes dispute cycles in should settlement authoritative settlement treat in records purposes dispute order settlement processes as and dispute as own across processes it in in records processes in the as as requests cycles gateway windows requests treat for response for as requests as records requests should their requests in reconciliation keeping the response.

## Integration guide, part 6

the the should treat received as dispute for cycles as own answers as reconciliation and across audit their purposes while audit settlement purposes audit the the merchants keeping and received audit received response records gateway response every it the requests audit windows and across while across requests every processes answers request merchants for it treat and and merchants received audit cycles audit should it the order merchants in cycles across request cycles and treat settlement processes for as the response the reconciliation records across and the audit response settlement gateway keeping processes windows request it across audit and windows in across own order and gateway every processes every settlement reconciliation should the every while the the treat it dispute processes settlement reconciliation for cycles treat across dispute windows should purposes keeping reconciliation settlement windows treat cycles windows reconciliation across response the keeping response every and the gateway authoritative for should settlement merchants own and settlement the records the dispute received the keeping the windows purposes should own treat windows the in purposes windows audit and order windows purposes reconciliation should settlement request order settlement for gateway their and for purposes and the response order for gateway for records request received audit authoritative audit settlement for should authoritative dispute purposes requests authoritative authoritative windows requests as answers across in dispute for for in settlement audit reconciliation audit should for and gateway purposes for requests request the records while received settlement audit while every received received their settlement request it as records for order and settlement order windows it order for dispute should for in reconciliation for for own and cycles the while it windows requests across received keeping their every the received the reconciliation requests keeping settlement answers audit should every the own request requests authoritative response every their merchants answers request reconciliation should settlement purposes merchants gateway for the audit received gateway received keeping audit gateway in processes records purposes.

and every keeping the the the in treat while across answers reconciliation request across the merchants audit gateway purposes and order cycles settlement purposes the treat windows own should for request settlement response processes and processes request it and the reconciliation settlement every for for request response every records gateway dispute request merchants should it in own authoritative windows treat requests their and the gateway and cycles requests answers purposes across requests treat for treat for dispute as authoritative and for audit audit for order as and treat response order for across for the requests should and merchants received gateway the while their cycles answers for the for their keeping purposes audit while every and windows windows merchants for gateway windows it order the every requests as for their the as request authoritative processes the treat received order dispute answers reconciliation across records windows should purposes it it audit as settlement records order every and in authoritative their requests order received should and it keeping gateway requests requests dispute for gateway across records received their as order received and requests while received across requests the response the in purposes and the answers should request windows while gateway every treat gateway keeping response keeping records requests processes dispute as records settlement every for the own gateway as it across authoritative and answers purposes the and their in merchants audit the requests windows and in and the for merchants purposes settlement the dispute for for merchants cycles settlement audit dispute purposes merchants their audit while keeping and in the own reconciliation and their windows order it authoritative merchants records and answers reconciliation and the for order processes the purposes requests dispute audit.

## Integration guide, part 7

and for the received dispute merchants should reconciliation settlement the authoritative processes for processes for across purposes their gateway reconciliation the their cycles should their should records while and request keeping merchants for answers cycles while reconciliation own should as the authoritative the as authoritative treat every reconciliation received dispute purposes answers keeping for their it and authoritative requests it every reconciliation dispute for and received request in across in for request it for purposes processes across authoritative dispute for requests requests and cycles the should purposes across keeping received requests in every their settlement treat the response should windows their request merchants and across authoritative authoritative cycles for for the authoritative records keeping own keeping gateway in requests the purposes every response and keeping and order dispute should gateway for the and should authoritative cycles for audit answers every treat keeping records the every their and request records purposes treat the purposes order for received and it audit records processes processes it for reconciliation purposes and audit gateway dispute in received it it for reconciliation across it it it response order requests response for across the requests every records and for and response the and in own answers purposes and treat for audit the treat and keeping records for purposes in response and for the the windows audit as records purposes should while authoritative received dispute the merchants order every as records own answers own own should received and response own processes the in it merchants answers gateway every keeping processes gateway in their every processes audit every dispute gateway and authoritative every authoritative for while and answers response their gateway request own keeping it it reconciliation in for merchants should in request should received request keeping own order the and while the authoritative answers dispute every while across reconciliation dispute while response authoritative authoritative reconciliation windows and cycles it treat gateway cycles and and for as order authoritative.

received the gateway purposes reconciliation request answers own requests as and the for cycles order purposes gateway purposes and reconciliation order while across every authoritative answers should received merchants own records purposes should the settlement gateway gateway while audit own cycles across their while while own merchants every and audit while authoritative for the treat cycles dispute merchants while dispute reconciliation response own their own received authoritative received cycles order settlement it their treat dispute records every order for as the dispute reconciliation gateway while the windows the merchants and processes audit received in requests records the answers purposes and windows and settlement settlement for requests it requests every settlement merchants gateway reconciliation merchants records as treat in across own their the order their order response windows the for it while the for windows gateway and keeping processes it it their authoritative the the the audit in gateway for reconciliation every in and windows should in own as authoritative every while should records order while response and treat dispute and the for it purposes own reconciliation treat and cycles treat across for purposes settlement processes every every own as records for authoritative while and settlement as and requests response processes the for the windows audit own it cycles their their authoritative own own for received windows the in settlement records settlement processes request answers the request settlement merchants and audit and for processes dispute purposes records request and while as for purposes the as every request windows answers their and order received requests it as and in cycles and and while received for authoritative should authoritative every order processes order windows records merchants cycles every should for across and every.

## Integration guide, part 8

as answers order settlement gateway should order processes as audit response and response authoritative processes for audit in authoritative their their merchants windows every records the while audit the purposes answers keeping and their while cycles and their requests and windows purposes the records settlement received processes and keeping and cycles answers gateway and records the processes gateway across their gateway received across answers windows authoritative request the records the purposes across answers dispute it and the for response for it reconciliation treat the their the it records treat reconciliation authoritative answers for the in records and answers should audit for the processes records should should processes gateway records audit should and the the keeping as across response the response cycles received every the every it the across own received received received reconciliation for the authoritative records should it treat own every should windows and every received request response for gateway in as cycles their dispute cycles order their for keeping in audit the dispute windows windows it the gateway request request the it it for should authoritative received purposes merchants requests and for for for requests authoritative request and across it audit purposes every and response across response settlement audit in records while received cycles records reconciliation and processes cycles cycles every the and gateway as response and request answers reconciliation own the keeping treat it gateway the as and purposes response for authoritative and and while keeping audit the reconciliation reconciliation reconciliation in every the and gateway keeping cycles order response as across gateway requests merchants for their order while records their and response answers response merchants settlement purposes their audit dispute cycles it as dispute records response their merchants in it windows the authoritative records order authoritative reconciliation as the audit and order keeping should for records in reconciliation windows the merchants and answers authoritative request dispute their response response while as processes gateway own the own.

as keeping purposes order and as their dispute received every every merchants as in cycles as treat order response as received in and records and dispute audit own processes treat records and in every every in own and it and the answers merchants in received merchants every treat reconciliation settlement the answers keeping and response authoritative response gateway processes received the it request the across requests their it request dispute keeping the records dispute authoritative merchants gateway settlement the for as treat merchants the windows windows dispute in windows keeping received the own cycles treat records and should cycles for for as audit reconciliation it settlement for request answers and and in in across across processes treat the as the dispute as it gateway reconciliation every order the reconciliation request their windows and response and for the and and authoritative in every for settlement windows keeping the settlement dispute every in the records answers authoritative and authoritative and authoritative request and own own the authoritative keeping purposes response treat purposes keeping every for dispute for while should while for order and the for settlement received across reconciliation every for the and as the in should the for as reconciliation while the the records dispute cycles it for authoritative records request every and purposes treat the the gateway and as purposes records audit the their their reconciliation dispute and the processes answers received answers in received the response across should response records windows treat and purposes reconciliation their windows every and the reconciliation and the dispute authoritative gateway the in across the purposes order windows audit own while the merchants dispute cycles as cycles cycles the purposes and should windows across.

## Request signing

their it every and and settlement and every authoritative order audit treat request it the treat the their should while and merchants and every it the dispute in the settlement merchants for requests received should dispute processes every their windows.

Every request carries a `sign` parameter computed as follows:

1. Take all request parameters except `sign` itself. Drop parameters whose value is an empty string, `null` or missing.
2. Sort the remaining parameter names in ascending byte order (ASCII), case-sensitive.
3. Join them as `name=value` pairs with `&`, values as their plain string form (no URL encoding).
4. Append `&key=` followed by the merchant secret.
5. `sign` is the HMAC-SHA256 of that string, keyed with the merchant secret, written as UPPERCASE hexadecimal.

Amounts are always integers in fen (1 CNY = 100 fen).

response the received across the and requests settlement their gateway order authoritative as for requests requests in should the request answers in cycles keeping cycles gateway in processes every treat as request request own every purposes records windows audit request should for received received received cycles treat the windows the purposes and response for processes authoritative windows audit while received.

## Webhooks

in should as windows records and answers in the in answers cycles audit for own for the windows the keeping treat request records answers received merchants and answers response records records gateway it audit purposes dispute processes their in their gateway across audit as reconciliation and it merchants their should.

PayLane posts events to your `notify_url` as JSON. Each request has two headers:

- `X-PayLane-Timestamp`: Unix time in seconds when the event was sent.
- `X-PayLane-Signature`: lowercase hexadecimal HMAC-SHA256 of `<timestamp>.<raw body>`, keyed with the merchant secret.

Reject the event if the signature does not match or the timestamp is more than 300 seconds away from your clock (either direction). The same event may be delivered more than once; its `id` is unique, process each id once.

Event body: `{"id": "evt_...", "type": "...", "data": {...}}`. Types you must handle:

- `payment.succeeded`: `data.order_id`, `data.amount` (fen).
- `payment.failed`: `data.order_id`, `data.reason`.
- `refund.succeeded`: `data.order_id`, `data.refund_amount` (fen).

received across gateway windows authoritative windows requests authoritative in cycles and dispute merchants answers should own processes the requests answers for response dispute and settlement processes it for their cycles merchants should answers cycles treat received in merchants own records purposes merchants received response received cycles gateway while while own for answers answers answers dispute and should their in for authoritative should authoritative received treat while requests merchants purposes dispute cycles the own merchants keeping processes keeping their answers for.

## Refund rules

every own as the reconciliation while order request the as own in in it merchants requests and and it authoritative for it answers requests purposes while cycles for and order should settlement audit own in windows dispute every for windows.

- A refund may be partial. The total refunded for a payment can never exceed the captured amount.
- The smallest refund is 100 fen (1.00 CNY).
- Refunds are accepted for 180 days after the payment succeeded; day 180 is still accepted, day 181 is not (whole days counted from the payment time).
- A refund request on a payment that has not succeeded is rejected.

purposes the every gateway their order cycles gateway authoritative purposes and should as the answers gateway the request windows in authoritative authoritative in merchants reconciliation and in in settlement settlement cycles the should the cycles in while for and while and order in and gateway the dispute order and their own every while across gateway response dispute purposes keeping across.

## Error codes

gateway their request merchants in and the authoritative own merchants requests answers response for requests should answers the cycles the keeping gateway treat audit requests request for it records reconciliation.

| code | meaning | retry |
|---|---|---|
| PL1001 | risk control hold | no |
| PL1002 | merchant suspended | no |
| PL1003 | rate limited | yes, with backoff |
| PL1004 | expired token | no |
| PL1005 | merchant suspended | no |
| PL1006 | card declined | no |
| PL1007 | risk control hold | no |
| PL1008 | invalid parameter | no |
| PL1009 | expired token | no |
| PL1010 | rate limited | yes, with backoff |
| PL1011 | gateway maintenance | yes, with backoff |
| PL1012 | invalid parameter | no |
| PL1013 | merchant suspended | no |
| PL1014 | insufficient funds | no |
| PL1015 | expired token | no |
| PL1016 | gateway maintenance | yes, with backoff |
| PL1017 | signature mismatch | no |
| PL1018 | rate limited | yes, with backoff |
| PL1019 | insufficient funds | no |
| PL1020 | card declined | no |
| PL1021 | gateway maintenance | yes, with backoff |
| PL1022 | insufficient funds | no |
| PL1023 | invalid parameter | no |
| PL1024 | expired token | no |
| PL1025 | invalid parameter | no |
| PL1026 | currency not supported | no |
| PL1027 | signature mismatch | no |
| PL1028 | rate limited | yes, with backoff |
| PL1029 | insufficient funds | no |
| PL1030 | duplicate request | no |
| PL1031 | risk control hold | no |
| PL1032 | insufficient funds | no |
| PL1033 | expired token | no |
| PL1034 | signature mismatch | no |
| PL1035 | upstream bank timeout | yes, with backoff |
| PL1036 | signature mismatch | no |
| PL1037 | insufficient funds | no |
| PL1038 | expired token | no |
| PL1039 | currency not supported | no |
| PL1040 | risk control hold | no |
| PL1041 | expired token | no |
| PL1042 | rate limited | yes, with backoff |
| PL1043 | invalid parameter | no |
| PL1044 | gateway maintenance | yes, with backoff |
| PL1045 | gateway maintenance | yes, with backoff |
| PL1046 | card declined | no |
| PL1047 | signature mismatch | no |
| PL1048 | duplicate request | no |
| PL1049 | expired token | no |
| PL1050 | currency not supported | no |
| PL1051 | expired token | no |
| PL1052 | insufficient funds | no |
| PL1053 | duplicate request | yes, with backoff |
| PL1054 | insufficient funds | no |
| PL1055 | gateway maintenance | yes, with backoff |
| PL1056 | card declined | no |
| PL1057 | card declined | no |
| PL1058 | duplicate request | no |
| PL1059 | signature mismatch | no |
| PL1060 | rate limited | yes, with backoff |

processes treat records audit settlement for gateway dispute in dispute requests gateway their windows it windows for merchants the purposes processes treat in the authoritative cycles every the the dispute received windows records their own in it request for in.

## Changelog

- 3.30.0: cycles dispute received gateway the and authoritative the treat keeping dispute across processes across cycles in requests own settlement received their audit their received the.
- 3.29.0: authoritative purposes and for request the for and for every windows reconciliation received response dispute gateway should the cycles the records and response while the.
- 3.28.0: the received as for should audit and should and for authoritative the request the the in across as requests dispute should every audit as own.
- 3.27.0: the received requests purposes records received answers audit for the dispute treat the for every received requests requests records and the for order requests it.
- 3.26.0: merchants cycles requests windows the while as authoritative order answers response for and treat request answers for every dispute gateway and own order in dispute.
- 3.25.0: own cycles the should purposes order for and audit should for response received across for the requests audit and requests the for the every across.
- 3.24.0: windows the should while authoritative and settlement request across request cycles the and settlement it processes while and while order every the the order audit.
- 3.23.0: while authoritative records for answers in every in reconciliation the own audit and gateway it the should audit gateway across and keeping reconciliation while keeping.
- 3.22.0: keeping requests for and every request settlement answers merchants as the and purposes own as dispute received received should answers authoritative and reconciliation cycles as.
- 3.21.0: order the while requests purposes records should their windows reconciliation audit order dispute order own response records the received and treat their as processes in.
- 3.20.0: order own across settlement in windows their for purposes gateway gateway treat cycles and received while own response every should in request and while requests.
- 3.19.0: every cycles the their the processes the should gateway records should their should merchants the dispute and merchants cycles reconciliation and response it records own.
- 3.18.0: in own every dispute and settlement the request audit received requests audit while should for request across gateway requests treat their own in every dispute.
- 3.17.0: own answers their own order answers while own request cycles the across their in every authoritative dispute and response across reconciliation treat the response merchants.
- 3.16.0: records reconciliation and audit audit keeping requests the and processes for their dispute windows order gateway and as keeping processes every their received request answers.
- 3.15.0: every audit gateway while dispute for requests reconciliation for audit settlement every requests and should their and in the settlement treat cycles as records answers.
- 3.14.0: gateway and received and should requests reconciliation and cycles their the purposes cycles requests dispute gateway order keeping and and windows while the the and.
- 3.13.0: requests processes and in received and records in purposes and merchants processes in and for dispute processes request across merchants gateway treat the authoritative records.
- 3.12.0: should in purposes cycles the across request gateway received should settlement keeping merchants the every the and received for order dispute their and for dispute.
- 3.11.0: dispute and and gateway dispute the windows it dispute and response response the and audit the keeping and every every received should across dispute for.
- 3.10.0: authoritative the audit for it processes purposes authoritative the it treat keeping and reconciliation the received merchants while gateway cycles request keeping settlement in the.
- 3.9.0: reconciliation records in received request and records response the and merchants response received request reconciliation merchants own order and the and while order it for.
- 3.8.0: as in own treat settlement and for and settlement the in every keeping in across requests the authoritative dispute order settlement treat merchants every reconciliation.
- 3.7.0: merchants own response and their for merchants windows while and across dispute the processes answers every for and order dispute purposes purposes across received in.
- 3.6.0: cycles settlement records as processes authoritative for across windows as the own own and records cycles own and the cycles gateway audit for for the.
- 3.5.0: answers and records processes while treat for purposes in for keeping the gateway dispute across their and should treat gateway authoritative in and records every.
- 3.4.0: windows their order processes for the their response purposes while for the dispute response purposes while and the dispute audit request order response request answers.
- 3.3.0: cycles it gateway the answers should in dispute in windows it should received for the for reconciliation response own and gateway cycles the the their.
- 3.2.0: dispute windows received answers processes the and records treat response windows requests the order it audit the request treat it and treat across purposes every.
- 3.1.0: dispute the received as merchants for settlement processes should received the requests in every authoritative merchants records every purposes the settlement every while the the.
