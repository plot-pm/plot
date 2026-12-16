import { deliveryTabRenderer } from './delivery-tab.tsx';
import { registerDeliveryTab } from '../tab-renderers.ts';

// The Delivery extension's client half. `index.html` loads this module before
// `main.tsx`, so the renderer is registered before the app first renders; a
// client built without it shows no Delivery tab.
registerDeliveryTab(deliveryTabRenderer);
