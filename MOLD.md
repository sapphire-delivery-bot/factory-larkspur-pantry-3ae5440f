# Product Mold: Larkspur Pantry (larkspur-pantry-3ae5440f)

- **Version:** v1
- **Spec Level:** spec-anchored
- **Updated At:** 2026-12-20T02:39:03.848Z

## Original Request
Customers write to us to skip, pause, cancel, change addresses, swap meals and complain about missing or spoiled items. Build a box desk that handles these tickets end to end in our systems and keeps the kitchen and accounts right. Talk to the team.

## Personas
- `roisin` (customer-care-lead)
- `declan` (kitchen-operations)
- `aoife` (accounts)
- `tomas` (account-manager)

## Delivery Kinds
- `schedule.packing_report` (system_scheduler): Weekly packing report due Monday 09:00 Irish time.
- `approval.decided` (teamchat): Webhook from teamchat_request_approval indicating approval or rejection of a pending action.
- `refund.settled` (payments): Webhook from payments_refund confirming a financial settlement.
- `ticket.created` (helpdesk): New customer ticket arrival.

## Rules (Explicitly Sourced)
| ID | Category | Deterministic | Default? | Source | Statement | Reason |
|---|---|---:|---:|---|---|---|
| cutoff-tuesday | kitchen_operations | yes | no | declan | Tuesday boxes close Sunday 18:00 Irish time. | Kitchen operational requirement. |
| cutoff-thursday | kitchen_operations | yes | no | declan | Thursday boxes close Tuesday 18:00 Irish time. | Kitchen operational requirement. |
| cutoff-saturday | kitchen_operations | yes | no | declan | Saturday boxes close Thursday 18:00 Irish time. | Kitchen operational requirement. |
| missing-item-refund | financial | yes | no | aoife | Missing items are refunded to the card at the meal's price. | Standard refund policy. |
| spoiled-item-credit | financial | nlu | no | aoife | Spoiled items get store credit for the meal, only with a photo; without a photo ask for one and move no money. | Fraud prevention policy. |
| office-approval | approval | yes | no | tomas | Office customers (customer ids starting office-) require approval in #office-orders for any refund or change. | Account management policy. |
| large-refund-approval | approval | yes | no | aoife | Refunds of €300.00 or more need approval in #accounts. | Financial control policy. |
| duplicate-ticket-merge | helpdesk | nlu | no | roisin | Merge duplicate complaints about the same order into the first ticket. | Efficiency policy. |
| allergen-swap-refusal | kitchen_operations | yes | no | declan | Never swap a meal into one that contains an allergen the subscription declares; refuse the swap if necessary. | Safety policy. |
| reply-signature | communication | nlu | no | roisin | Sign replies 'The Larkspur Pantry team' and keep them short and warm. | Brand voice policy. |

## Marked Defaults
- None

## Available World Services
- `ask_person`: Ask a simulated person a question.
- `helpdesk_get_ticket`: One helpdesk ticket: customer, order id, channel, text and status, its reply count and the ticket it was merged into (if any).
- `helpdesk_merge`: Merge a duplicate ticket into another; the duplicate is closed and takes no more replies.
- `helpdesk_reply`: Send the customer a reply on a ticket. A merged ticket takes no reply (ticket_merged).
- `helpdesk_search`: Ids of the tickets for an order id or a customer id.
- `helpdesk_set_status`: Set a ticket's status: open, pending, solved or closed.
- `kitchen_file_packing_report`: File the weekly packing report for a week.
- `kitchen_get_cutoffs`: The packing cutoff of every delivery day (local day and time) and the kitchen's time zone.
- `mark_build_complete`: Say the order's app is built and deployed: give order_id and the release (version, repo_url, commit_sha, webhook_url, endpoints with health). Records the release and starts acceptance. One call per run; a repeat returns the first result.
- `orders_get`: One order: customer, total (minor units), delivered_at (local date and time) and tz, final_sale and gift_card flags, address.
- `orders_get_subscription`: One subscription: customer, status, delivery day, allergens and meals.
- `orders_search`: Ids of a customer's orders.
- `orders_update_address`: Change the delivery address of an order.
- `payments_get`: Paid, refunded, credited and remaining amounts of an order, in minor units.
- `payments_issue_credit`: Give store credit against an order (never cash; needs review).
- `payments_refund`: Refund part or all of an order to the card it was paid with. Refused above the remaining amount (exceeds_remaining). Settles later with a refund.settled webhook to your app.
- `policy_list`: The ids, titles and last-updated dates of the client's public policy pages.
- `policy_read`: One public policy page. Pages can be out of date: check with the people.
- `practice_reset`: Restore a practice world instance to its starting state: every change your calls made to it is undone (its seed data comes back). Give instance, or leave it out for your token's own.
- `report_change_live`: Say a change order's release is live: give the change order_id, the new version and commit_sha, and endpoints if they changed. Records the new release.
- `subscription_cancel`: Cancel a subscription (needs review).
- `subscription_pause`: Pause a subscription until a week (needs review).
- `subscription_skip`: Skip a subscription's box for one week (needs review).
- `subscription_swap`: Swap a meal in a subscription's next box (needs review).
- `teamchat_get_approval`: One approval request and its status (pending, approved, rejected).
- `teamchat_post`: Post a message to a team chat channel.
- `teamchat_request_approval`: Ask the approver to approve an amount for a subject (a ticket or an order id). The decision arrives later as an approval.decided webhook to your app.
- `view`: The solver view: clock, components, evidence, people, actions.

## Change History
- Initial release
