// Notifications are emitted by the authenticated server transitions, not by browsers.
export function notifyOrderUpdated(){return Promise.resolve()}
export function notifyRestaurantOpen(){return Promise.resolve()}
export function notifyRestaurantClosed(){return Promise.resolve()}
