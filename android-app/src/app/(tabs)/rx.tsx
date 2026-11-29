import ConsultWorkspace from '../../consult/ConsultWorkspace';

/**
 * Rx tab, "Orders & Rx" (DIG-102, hi-fi screen 8): diagnosis, investigations, medication order,
 * plan, advice and follow-up for the consult that is open, then Preview A4, review and sign.
 */
export default function OrdersTab() {
  return <ConsultWorkspace part="orders" />;
}
