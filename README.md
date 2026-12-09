# TrackFood

Order food and track your nutrition in one app, built with Express, MongoDB and plain JavaScript (no build step).

- **Ordering:** a menu with search and filters, a cart, checkout (cash on delivery) and live order status.
- **Food diary:** log meals, set calorie and macro goals, see a 7-day chart, and add a delivered order to the diary in one click.
- **Admin panel:** move orders through their statuses, assign riders, manage the menu, and set account roles (user, delivery partner, admin). The **Riders** tab shows each driver's login hours, sessions, deliveries, pay and cash collected for today, yesterday, this or last week, or this month.
- **Delivery partner app:** riders get their own app instead of the menu, cart and tracker:
  - **Home:** an online/offline switch, today's earnings, orders, login hours and cash in hand, the current order (pickup → drop, call the customer, directions) and new order requests.
  - **History:** delivered orders by day, with what was earned on each.
  - **Earnings & login hours:** totals, a day-by-day table (first login, last logout, hours, orders, earnings) and every login session.
  - Logging in starts a session and logging out ends it; a session also ends after 2 hours without activity. Pay per order is set by `riderPay` in `config/appConfig.js`.
- **Auth:** bcrypt password hashing and JWT in an httpOnly cookie.

## Run locally

Needs Node.js 18 or newer and a running MongoDB.

```bash
npm install
cp config/config.env.example config/config.env   # then edit the values
npm start                                         # http://localhost:5000
```

The menu is filled with sample dishes the first time the app connects to an empty database.

To make the **first** admin, register an account, then run the command below. After that, admins can change roles from Admin → Users.

```bash
npm run make-admin -- you@example.com
```
