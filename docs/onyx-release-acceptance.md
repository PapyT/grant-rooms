# Onyx V2 release acceptance

This is an isolated candidate, not a production promotion. The existing production and wallet QA deployments remain unchanged.

## Boundaries

- Uses the already deployed Onyx V2 realms; no redeployment or migration of funds.
- Normal program names are supported. New programs may be created by the designated test wallet.
- Transactions in this candidate are limited to program #2 and other programs owned by that test wallet. Public program #1 is excluded. This is an application-level safeguard, not a blockchain security boundary.
- All signing occurs in Adena, with the user reviewing the exact transaction. A confirmed chain result is required before recording success.
- Unverified transaction hashes and unresolved keyed requests are preserved. No automatic resubmission.

## Evidence required before promotion

Record the signer role, exact transaction hash, committed height, expected state change, verified resulting state and any rejection reason. Do not record passwords, private keys or seed phrases.

| Acceptance gate | Status |
| --- | --- |
| Program creation, cancellation, retry, restoration via Adena | Passed on the previous isolated wallet build |
| Normal-name creation via Adena on this candidate | Pending |
| Individual room creation and funding via Adena | Pending |
| Atomic room/funding batches via Adena | Pending |
| Independent vendor account invoice issuance and voiding | Pending |
| Authorized manager settlement, exact debit/credit and receipt | Pending |
| Wrong room, insufficient funds, replay and wrong signer rejection | CLI evidence exists; candidate wallet acceptance pending |
| Manager nomination/acceptance, freeze/resume and threshold approval | CLI evidence exists; candidate wallet acceptance pending |
| Closure/return, ownership nomination/acceptance, sweep | Candidate wallet acceptance pending |
| Final responsive and recovery regression suite | Required after any subsequent changes |
| Primary deployment promotion | Blocked until acceptance evidence is complete |

Use disposable Onyx accounts only. Test with small amounts, inspect the terms and fees in Adena, and confirm each result independently. Public case study records must not be modified.

After acceptance: remove acceptanceOwner/acceptancePrograms from the release manifest, preserve all transaction validation and wallet locks, retain a discreet Onyx testnet warning, rerun regressions, review the final PR, and publish to the primary domain. Do not describe Onyx test GNOT as real assets.

## Public release configuration

The public release branch uses the same V2 realm addresses, request validation, receipt verification, and browser signing coordination, with the acceptance-account allowlist removed. Its interface shows the Onyx testnet network indicator rather than a development banner. The campus scenario is a documented on-chain testnet case study, not a claimed external customer deployment.

The production domain is not to be switched until the real Adena acceptance gates above pass. Automated UI checks, client tests and earlier CLI settlements are distinct from actual extension-signed acceptance. Publish the tested public-release commit without regenerating a different deployment manifest.
