# TrackFood

Order food and track your nutrition in one app, built with Express, MongoDB and plain JavaScript (no build step).

- **Ordering:** a menu with search and filters, a cart, checkout (cash on delivery) and live order status.
- **Food diary:** log meals, set calorie and macro goals, see a 7-day chart, and add a delivered order to the diary in one click.
- **Admin panel:** manage the menu and move orders through their statuses.
- **Auth:** bcrypt password hashing and JWT in an httpOnly cookie.

## Run locally

Needs Node.js 18 or newer and a running MongoDB.

```bash
npm install
cp config/config.env.example config/config.env   # then edit the values
npm start                                         # http://localhost:5000
```

The menu is filled with sample dishes the first time the app connects to an empty database.

To make an account an admin, register it first, then run:

```bash
npm run make-admin -- you@example.com
```
