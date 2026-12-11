
# Public Onyx V2 activation evidence and remaining gates

## Verified public state (2026-12-10)

Source commit: ad7d2876b966b6f2396f43addc839ac5abd70971.
Chain: onyx-1. Namespace: g1zdu6egnzcx2dcqazmhu24ktycj73yh23fsgjx7.
All three staged packages had matching SHA-256 checksums before deployment.

| Package | Activation block |
|---|---:|
| grantvendor | 1765716 |
| grantrooms | 1765783 |
| grantviews | 1765813 |

All three returned status live and HTTP 200 at verification. Program 1 (Campus Innovation Grants), two room allocations of 10 GNOT each, and native deposits of 5 GNOT each were confirmed. The durable program and batch request keys were observed on-chain. Invoice 1 AV-104-V2 was issued at block 1765947. Payment at 1765951 moved 1 GNOT from Blue treasury to the vendor; Blue 4 GNOT, Red 5 GNOT. The two negative cases (wrong room and duplicate payment) failed in simulation, not as committed rejected transactions. The initial signer held all roles; this is not separate-party acceptance.

Public receipt: https://onyx.testnets.gno.land/r/g1zdu6egnzcx2dcqazmhu24ktycj73yh23fsgjx7/grantviews:receipt/1

Payment transaction hash (base64): YjCRII15a9VCKl9Hu9TtDYIrrPEj3V+XDU5+4jEtdSU=
Invoice transaction hash: 2sKOL/vFUimjuWAEKJcr+2KYrwq2zbXXHNLUJpa5Y88=

Separate manager and vendor test accounts received 10 GNOT each at 1766190 and 1766192 respectively. No further funding is required before the next tests.

## 2026-12-11: release freeze

The original and latest RPC endpoints repeatedly timed out from PAPY-T; previous responses reported 1760502 and 1761129, below the confirmed funding height 1766192, and package-not-found. This is inconsistent with the previously observed public state. The cause (node lag, inconsistent backend, rollback, local connectivity) has not been independently established. Never treat an old endpoint's absence response as proof that redeployment is safe.

The frontend checks a pinned minimum height of 1766192, chain ID, timestamp freshness, synchronization status and live treasury/vendor metadata before trusting a public node. The latest endpoint is a checked-in fallback, not a trusted chain identity. Reads can fail over; signing is requested once, on a verified endpoint, and never automatically resubmitted. In-memory health checks are cached for 15 seconds; signing preflight is fresh. This is a defensive client check, not a cryptographic light client: a load balancer can still route subsequent calls to a different backend. A legitimate chain reset requires a reviewed new manifest and acceptance evidence.

## Read-only preview

Run node scripts/build-v2-preview.mjs. It generates an isolated static copy at .tools/v2-preview/docs, with the exact V2 paths, feature flags and a separate local-storage version. It disables wallet signing, CLI command generation and transaction staging. The normal docs directory remains V1. Serve the preview locally with:
python -m http.server 4173 --bind 127.0.0.1 --directory .tools/v2-preview/docs

Open http://127.0.0.1:4173/dashboard.html?program=1. During an outage the preview should report unavailable or stale, not fabricate current balances. The landing sample is explicitly historical evidence. Native on-chain V2 views contain immutable legacy GitHub Pages links; follow the V2 preview/dashboard links directly. A new package version is needed to change immutable render links; do not redeploy purely for this reason.

## Remaining signed test sequence

First verify chain onyx-1, a synchronized current height at least 1766192, live packages, invoice 1 paid and both account funding records. Query manager, PendingManager, Frozen and room balances before retrying. Use the verified RPC and explicit local signer approval; never expose passphrases.

1. Funder proposes qa-manager for Blue room 1. Verify Frozen=true and PendingManager matches the nominated account.
2. Wrong signer attempts acceptance; expect proposed manager required. Nominated signer accepts. Verify new manager and Frozen=true.
3. Vendor issues a new distinct 0.5 GNOT invoice for Blue. Former manager and vendor attempts to pay must fail authorization. Assigned manager attempts while frozen must fail. Record exact rejection reason; simulation rejection is not a committed failure.
4. Funder unfreezes and sets approval threshold 0.1 GNOT. Manager payment before approval must fail. Funder approves exact invoice; manager pays. Verify Blue debited exactly 0.5 GNOT, Red unchanged, separate vendor recipient credited (account for any signer transaction fees), paid state and receipt. Duplicate invoice reference/request key and payment replays must fail.
5. Use a separate disposable room for closure tests. Request closure; attempt early close without manager consent; manager approves; funder closes; verify native refund, closed status and rejection of later funding/spending. Do not close the primary demo room.
6. Verify atomic invalid batch rollback and duplicate request protection with no unintended changes. Use exact expected errors and compare state before/after. Keep hashes and block heights for committed calls.
7. Actual Adena public preview signing and recovery tests must run only after the network is consistent and a separately reviewed signing-enabled preview is prepared. Verify user cancellation, wrong chain, no-hash recovery, same-key retry, fees and mobile UI.
8. Independent operator and independent developer trial; security review; final demo recording; release approval. Never describe developer self-testing as independent adoption.

## Demo storyboard (3 minutes, historical evidence unless reverified)

0:00-0:30: explain post-award grant accounting and why independent treasuries matter.
0:30-1:05: show program and two funded rooms, then vendor invoice with immutable terms.
1:05-1:45: show wrong-room rejection and correct settlement; compare Blue 5 to 4, Red 5 unchanged.
1:45-2:15: show receipt and transfer evidence; explain native sub-realms and cross-realm settlement.
2:15-2:45: show responsive workspace, batch setup and governance UI; label local or historical proof accurately.
2:45-3:00: explain constraints and next steps (independent users, external receipt consumer, verified public wallet and network reliability).


## Operator reconciliation command

Run node scripts/reconcile-onyx-v2.mjs from the repository on PAPY-T before any further public transactions. It checks both approved RPC endpoints in parallel, confirms the chain, freshness and minimum height, verifies three historical package activation records and five known transaction hashes, reads the paid invoice and receipt, room balances, current manager, pending nominee and freeze state, and queries all three signer balances. The process exits nonzero when neither endpoint passes. A timestamped report is saved under .tools/onyx-v2-evidence (ignored by Git). It is strictly read-only. Inspect the reported current state before choosing the next signed action; a passing report is not authorization to resubmit an ambiguous transaction. Mock tests cover stale, foreign, missing-package, wrong-transaction, inconsistent-receipt and regressing-node cases. Live positive verification remains pending until the RPC is reachable.

The public read-only V2 preview was deployed from branch v2-readonly-preview at commit dca19f8, with signing disabled. Production remains V1. On 2026-12-11 the reconciliation attempt timed out on both endpoints; no new signing or deployment occurred.

## 2026-12-11: alternative RPC verified

Cumulo publishes https://gno.rpc.testnet.cumulo.me for Onyx-1 (https://www.cumulo.pro/services/gnoland_testnet/conect). This is community-operated infrastructure, not an official Gno endpoint. From PAPY-T the full reconciliation passed at height 1779860, including three exact package activation heights, all five historical transaction anchors, the paid receipt, original manager with no pending nomination, Blue 4 GNOT, Red 5 GNOT, and signer balances of 252.4484, 10 and 10 GNOT. The gnokey executable also successfully queried the account and live treasury package via this endpoint. Both official endpoints timed out. Use Cumulo as a reviewed CLI testing alternative, with fresh state verification before each ambiguous retry. No wallet keys or passphrases are sent to an RPC; signed transactions are public. Do not treat a single provider as independent consensus verification. No new signed governance transaction has been committed yet; the read-only preview and production manifests remain unchanged pending tests.

## 2026-12-11: public CLI acceptance results

Cumulo RPC enabled the following successful public V2 signed tests. Transaction hashes were independently checked through PAPY-T against the same public RPC provider.

| Action | Block | Transaction hash (base64) |
|---|---:|---|
| Propose manager | 1779898 | haP9Bm0mTXng4RCemNIY/k+jGvE9mX5dvYw7j7pHkcI= |
| Accept manager | 1779928 | VVwKCz/MNnGMNT8XBYhGHgBq8l7tilTiVSf0JnfdsW0= |
| Set threshold | 1780172 | F1kVrM+2dfrCjHKou9itk8VYVYn/CkuCGr5cCjVpNoQ= |
| Unfreeze | 1780177 | LDVyX5Qn9MOqhKUNZiYYgZNmEfrdUM2B6GlTcV460ks= |
| Approve invoice 2 | 1780327 | Fc+pHfGYQNj5wXkzkhjgtMldhJM39N1LZztAnj/OxQU= |
| Pay invoice 2 | 1780351 | QOuy5okLecoJe0eGzDmHfPipCJQoZ4wJwK7Jj2UXSeY= |
| Create room 3 | 1780379 | mVjyFwbHPnRx8YcE/dIOxtgzCqXA0ZaGhAhTHi3E31c= |
| Fund room 3 | 1780385 | 8GJLV/ydWXXwcKaVxjFYfCll/jUAGifNnOlGcYMgZ5I= |
| Manager closure consent | 1780433 | bRDRyMAhnkN4EQssHqPiLJGIkM6+dmR6OF8zVzSpUvI= |
| Close room 3 | 1780438 | bncaN6zVnn1QLRHwWnezXfF14pzylcgwSvt9YJBM0Bo= |

Invoice 2 was verified open before settlement and paid afterward. Separate vendor wallet increased from 9.2357 to 9.7357 GNOT, Blue decreased 4 to 3.5 GNOT, Red remained 5 GNOT. Payment cost 0.5839 test GNOT including storage, paid separately by the manager. This is testnet economics, not a mainnet fee forecast. Closure request height 1780414 was observed in committed lifecycle state; manager consent and closure at 1780433/1780438 were within the 100-block notice. The closed room returned 1 GNOT tracked, zero untracked, to the owner. Final native balances were Blue 3.5, Red 5, closed room 0 GNOT.

User-operated public simulations rejected frozen-room payment, former-manager payment, unapproved payment, vendor approval, premature closure, invoice replay, reused funding key, funding a closed room, reactivation of a closed room, mixed valid/closed funding batch and duplicate vendor reference. They had height zero and no transaction hash: do not describe them as committed failed transactions. Final read-only checks confirmed exactly two invoices, no operation recorded for onyx-v2-batch-rollback-0001, no invoice recorded for onyx-v2-duplicate-invoice-0001, and all three balances unchanged. A network timeout before account lookup was separately resolved; it was not a contract result.

The tested three wallets were controlled by the same operator, not three independent people. Additional optional cases from the broader release protocol (wrong nominee acceptance, post-closure payment, ownership transfer, untracked funds sweep) are not certified on public Onyx by these results. Actual Adena signing, wallet recovery, external operator/developer trials, independent security review and production activation remain open.

Cumulo returned HTTP 200 with Access-Control-Allow-Origin: * for browser reads and HTTP 204 for POST preflight from the preview origin. CORS headers alone are not proof of actual extension signing. The endpoint is community operated and intermittently times out.
