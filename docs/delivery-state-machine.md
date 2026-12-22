# Order and delivery transitions

| Domain | Transition | Actor |
| --- | --- | --- |
| Seller fulfillment | Pending → Accepted → Processing → Ready for dispatch | Owning seller |
| Local pickup | Ready for dispatch → Completed | Owning seller |
| Eligible cancellation | Pending, accepted, processing, or ready → Cancelled or rejected | Buyer, owning seller, or permitted staff under the applicable action |
| Manual shipment | Created → Booked → Out for delivery → Delivered | Owning seller books, assigned driver starts and completes |
| Manual exception | Out for delivery → Exception → Out for delivery | Assigned driver |
| Carrier shipment | Booked → Picked up → In transit → Out for delivery → Delivered | Authenticated carrier tracking or reconciliation |
| Driver assignment | Assigned → Accepted → Completed, or revoked and reassigned | Delivery staff and the assigned driver |
| COD | Due → Collected | Assigned driver records the full amount once |

One home-delivery parcel belongs to each seller order. Completing a parcel completes that seller order. Collection and delivery proof are separate records. The current driver records the recipient name and an optional delivery note. The customer sees progress per parcel.

Cancellation acts on one seller order. The transaction restores its stock and voids its pending payment. After booking, a carrier order requires a confirmed predispatch cancellation before the backend restores stock. An out-of-order event cannot reverse a completed delivery. Delivery exceptions preserve past scans.

Location sharing starts after the driver grants browser permission. Delivery can proceed without device location. The latest point records the capture time, receipt time, and accuracy. A reassignment, stop, exception, or delivery completion clears the visible point. The buyer page labels an older sample as last known while waiting for the next point.
