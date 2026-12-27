# Booking payment and confirmation handoff

## Send the first handoff to Per

After Official Verify accepts the initial deposit or full payment, send the internal handoff to the Payments (Confirm) Telegram topic Per uses. Include the Session reference, the customer confirmation link, and either the model confirmation link or the model identity link for that Session. Label the model action clearly. Record whether Telegram accepted the notification and surface any failed delivery for review.

Use the dedicated Admin-to-Telegram credential. Production Admin must have the credential that matches the Telegram router. Verify the destination and use one controlled Session before reviewing the earlier failed deliveries.

## Send the customer link through LINE OFC

Use the existing Per Rename lookup to choose the unique Client for the Session. Send the signed customer confirmation link immediately after the initial payment is verified and the Client is linked. Resolve the recipient using the LINE identity linked to that Client and check consistency with the Session. An ambiguous rename or conflicting identity stays with Per for review. The customer path can proceed while the model is still being linked. Send-only retries use the original reviewed payment and the per-recipient delivery record.

Deliver through the existing LINE OFC Worker and its dedicated LINE channel credentials. The Admin worker owns the decision to send. The LINE worker owns the transport. Keep the customer confirmation destination for the current Production release.

## Link the model and resume the same Session

Per passes the Session's signed model identity link to the model. MY MODEL verifies the LINE login for that Session and offers to connect Telegram using the existing one-time binding. The Owner Model Link queue shows the pending claim and its Session. Per chooses the approved Drive folder and confirms the match against the canonical Model. The server re-reads the Session and verifies the claim and folder match.

After the Session points to the approved Model, resume only that model's confirmation for the original verified payment. Issue or reissue the signed model confirmation link for that Session and send it to the verified LINE account. Use verified Telegram if LINE is unavailable. Mark delivery only after the provider accepts it. An expired claim, identity mismatch, missing route, or cancelled Session stays visible to Per. Record which role and channel completed the handoff so resuming the model does not repeat a delivery the customer already received.

The final payment uses the same proof and Official Verify workflow. Send a separate Telegram alert for the final slip and its review outcome. The initial job-confirmation handoff remains associated with the deposit or full payment.

## Acceptance before Production

1. Submit a synthetic initial proof from the web and from LINE OFC and confirm both forms of evidence can be matched to the controlled Session.
2. Approve the deposit once. Verify Per sees the internal Telegram handoff. Verify a unique Per Rename reaches the correct customer's LINE account immediately while the model is pending.
3. Open the identity link as the test model. Verify LINE, bind Telegram, and confirm the correct folder and Session from the Owner queue.
4. Verify the model sees its own confirmation in MY MODEL. Exercise both LINE delivery and Telegram fallback. Replay the approvals and confirm the recipients do not receive duplicate links.
5. Receive and approve the final proof. Verify the second Telegram alert and the final payment stage for that same Session.
