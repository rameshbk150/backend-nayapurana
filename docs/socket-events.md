# Marketplace realtime events

Request a short-lived socket ticket with `POST /api/chat/socket-ticket`, then connect using `auth.ticket` on the existing Socket.IO endpoint. The server joins a room for the authenticated marketplace account. The client has no endpoint for subscribing to another account's room.

| Event | Recipient | Payload `id` |
| --- | --- | --- |
| `order.updated` | Buyer or order seller | Buyer purchase or seller order reference |
| `shipment.updated` | Buyer | Shipment ID |
| `shipment.location.updated` | Buyer | Shipment ID |
| `shipment.location.unavailable` | Buyer | Shipment ID |
| `delivery.assignment.updated` | Affected driver | Assignment ID |
| `support.message.created` | Ticket owner | Conversation ID |
| `support.ticket.updated` | Ticket owner | Ticket ID |

Events carry IDs as strings. Fetch the authorized API snapshot on load, reconnect, and after an event. Location events contain no coordinates. GET the owned shipment's location or tracking snapshot for the latest permitted position.

The backend inserts events in MySQL in the transaction that makes the associated change. The server publishes pending events to the user's room and marks them published. Clients tolerate duplicate and missed events by refreshing the snapshot. The marketplace also polls tracking and ticket details while open. Staff live screens refresh through their permission-checked APIs.
