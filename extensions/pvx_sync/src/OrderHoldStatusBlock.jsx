/** @jsxImportSource preact */
import '@shopify/ui-extensions/preact';
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

const FUNCTIONS_URL = 'https://australia-southeast1-foxtware-rocks.cloudfunctions.net';
const GET_URL = `${ FUNCTIONS_URL }/kitsuchanPeoplevoxOrderGetWithItems`;
const EDIT_URL = `${ FUNCTIONS_URL }/kitsuchanPeoplevoxOrderEdit`;
const DELETE_URL = `${ FUNCTIONS_URL }/kitsuchanPeoplevoxOrderDelete`;
const SYNC_URL = `${ FUNCTIONS_URL }/kitsuchanPeoplevoxOrderSyncFromShopify`;
const LOGO_URL = 'https://kitsuchan-446695340286.australia-southeast1.run.app/kitsuchan.png';

const STATUS_NAMES = {
  0: 'New',
  2: 'Allocated',
  4: 'Picked',
  5: 'Despatched',
  6: 'Cancelled',
  7: 'Partially allocated',
  8: 'Partially picked',
  9: 'Partially despatched',
};
const ALERT_STATUSES = [ '0', '7' ];
const FINISHED_STATUSES = [ '5', '6', '9' ];
// Delete and sync aren't offered once picking starts, or on statuses we don't recognise (e.g. being picked)
const UNPICKED_STATUSES = [ '0', '2', '7' ];
// Views that replace the whole block with a message
const BLOCKED_VIEWS = [ 'too-old', 'archived', 'not-shippable', 'fulfilled' ];

export default async () => {
  render(<Extension />, document.body);
};

function gidToId(gid) {
  if (!gid) return '';
  const parts = String(gid).split('/');
  return parts[ parts.length - 1 ] ?? '';
}

async function shopifyDataGet(id) {
  const res = await fetch('shopify:admin/api/graphql.json', {
    method: 'POST',
    body: JSON.stringify({
      query: `query Order($id: ID!) {
        shop { myshopifyDomain }
        order(id: $id) {
          name
          closed
          cancelledAt
          displayFinancialStatus
          lineItems(first: 250) { nodes { requiresShipping fulfillmentStatus quantity currentQuantity } }
        }
      }`,
      variables: { id },
    }),
  });

  const body = await res.json();
  if (!body.data || body.errors) {
    throw new Error(JSON.stringify(body.errors ?? body, null, 2));
  }

  return body.data;
}

function initialView({ closed, cancelledAt, lineItems }) {
  const shippableItems = lineItems.nodes.filter((item) => item.requiresShipping);

  // Shopify archives most cancelled orders, but those can still need holding or deleting
  if (closed && !cancelledAt) return 'archived';
  if (!shippableItems.length) return 'not-shippable';
  if (shippableItems.some((item) => item.fulfillmentStatus !== 'unfulfilled')) return 'fulfilled';
  return 'idle';
}

// Cancelled, refunded, or with shippable items removed (sync would send the original quantities)
function isSyncBlocked({ cancelledAt, displayFinancialStatus, lineItems }) {
  return Boolean(cancelledAt)
    || displayFinancialStatus === 'REFUNDED'
    || lineItems.nodes.some((item) => item.requiresShipping && item.currentQuantity < item.quantity);
}

function detailsFromOrder(order, shopifyOrder) {
  const shippableItems = shopifyOrder.lineItems.nodes.filter((item) => item.requiresShipping);

  return {
    found: true,
    orderName: shopifyOrder.name,
    status: STATUS_NAMES[ order.Status ] ?? `Status ${ order.Status }`,
    statusAlert: ALERT_STATUSES.includes(order.Status),
    serviceType: order.ServiceType,
    itemCount: order.items.length,
    itemCountMatches: order.items.length === shippableItems.length,
    onHold: order.OnHold === 'True' && order.StopShip === 'True',
    canHold: !FINISHED_STATUSES.includes(order.Status),
    canDeleteOrSync: UNPICKED_STATUSES.includes(order.Status),
  };
}

async function callEndpoint(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ await shopify.auth.idToken() }`,
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }

  if (res.ok && body?.ok === true) {
    return body.data;
  }

  if (body?.error?.code === 'NOT_FOUND') {
    return null;
  }

  throw new Error(JSON.stringify(body?.error ?? body ?? { status: res.status, text }, null, 2));
}

function Extension() {
  const { i18n, data } = shopify;

  const orderGid = data.selected?.[ 0 ]?.id;
  const orderId = gidToId(orderGid);
  const shopifyDataRef = useRef(null);

  const [ view, setView ] = useState('init');
  const [ details, setDetails ] = useState(null);
  const [ errorText, setErrorText ] = useState('');
  const [ pendingAction, setPendingAction ] = useState(null);
  const [ confirmingDelete, setConfirmingDelete ] = useState(false);

  useEffect(() => {
    if (!orderGid) return;

    shopifyDataGet(orderGid)
      .then((shopifyData) => {
        // Without the read_all_orders scope, Shopify returns null for orders over 60 days old
        if (!shopifyData.order) {
          setView('too-old');
          return;
        }

        shopifyDataRef.current = shopifyData;
        setView(initialView(shopifyData.order));
      })
      .catch((err) => {
        console.log('pvxOrderBlockError', err);
        setErrorText(err instanceof Error ? err.message : String(err));
        setView('error');
      });
  }, []);

  async function runAction(url, pendingKey, extraPayload = {}, toDetails = (responseData, _shopifyOrder) => responseData) {
    setPendingAction(pendingKey);

    try {
      if (!shopifyDataRef.current) {
        shopifyDataRef.current = await shopifyDataGet(orderGid);
      }
      const { shop, order: shopifyOrder } = shopifyDataRef.current;

      const responseData = await callEndpoint(url, {
        shopDomain: shop.myshopifyDomain,
        orderId,
        ...extraPayload,
      });

      const orderDetails = responseData === null ? null : await toDetails(responseData, shopifyOrder);
      setDetails(orderDetails);
      setView(orderDetails?.found ? 'found' : 'notFound');
    } catch (err) {
      console.log('pvxOrderBlockError', err);
      setErrorText(err instanceof Error ? err.message : String(err));
      setView('error');
    } finally {
      setPendingAction(null);
    }
  }

  // Edit doesn't return the order, so update the hold here once it succeeds
  function setHold(hold) {
    runAction(
      EDIT_URL,
      'hold',
      { orderPayload: { SalesOrderNumber: orderId, OnHold: hold, StopShip: hold } },
      () => ({ ...details, onHold: hold }),
    );
  }

  function deleteOrder() {
    setConfirmingDelete(false);
    runAction(DELETE_URL, 'delete');
  }

  function syncOrder() {
    runAction(
      SYNC_URL,
      'sync',
      {},
      async (_, shopifyOrder) => detailsFromOrder(await callEndpoint(GET_URL, { orderId }), shopifyOrder),
    );
  }

  function checkOrder() {
    setView('loading');
    runAction(GET_URL, 'check', {}, detailsFromOrder);
  }

  const isBusy = pendingAction !== null;
  const isFound = view === 'found';
  const syncBlocked = shopifyDataRef.current !== null && isSyncBlocked(shopifyDataRef.current.order);

  return (
    <s-admin-block heading={ isFound ? details.orderName : i18n.translate('status-block-heading') }>
      <s-stack direction="block" gap="base">
        { !orderId && (
          <s-banner tone="warning">
            <s-text>{ i18n.translate('status-block-no-order') }</s-text>
          </s-banner>
        ) }

        { orderId && view === 'init' && <s-spinner /> }

        { BLOCKED_VIEWS.includes(view) && (
          <s-text>{ i18n.translate(`status-block-${ view }`) }</s-text>
        ) }

        { orderId && view === 'idle' && (
          <s-stack direction="block" gap="base" alignItems="center">
            <s-image
              src={ LOGO_URL }
              alt="kitsuchan"
              inlineSize="fill"
              aspectRatio="1/1"
              objectFit="contain"
            />
            <s-button variant="primary" onClick={ checkOrder }>
              { i18n.translate('status-block-check') }
            </s-button>
          </s-stack>
        ) }

        { view === 'loading' && (
          <s-stack direction="inline" gap="base" alignItems="center">
            <s-spinner />
            <s-text>{ i18n.translate('status-block-checking', { id: orderId }) }</s-text>
          </s-stack>
        ) }

        { isFound && (
          <s-stack direction="block" gap="base">
            <s-stack direction="block" gap="small">
              <s-text>
                { i18n.translate('status-block-status') }: { details.status ?? '—' }{ details.statusAlert ? ' 🚨' : '' }
              </s-text>
              <s-text>
                { i18n.translate('status-block-service-code') }: { details.serviceType || '—' }
              </s-text>
              <s-text>
                { i18n.translate('status-block-items') }: { details.itemCount } { details.itemCountMatches ? '✅' : '❌' }
              </s-text>
              <s-text>
                { i18n.translate('status-block-on-hold') }: { i18n.translate(details.onHold ? 'status-block-yes' : 'status-block-no') }
              </s-text>
            </s-stack>

            <s-stack direction="inline" gap="small">
              <s-button
                disabled={ isBusy || !details.canHold }
                loading={ pendingAction === 'hold' }
                onClick={ () => { setHold(!details.onHold); } }
              >
                { details.onHold ? `${ i18n.translate('status-block-clear') } 🏁` : `${ i18n.translate('status-block-hold') } ✋` }
              </s-button>
              <s-button
                tone="critical"
                disabled={ isBusy || confirmingDelete || !details.canDeleteOrSync }
                loading={ pendingAction === 'delete' }
                onClick={ () => { setConfirmingDelete(true); } }
              >
                { i18n.translate('status-block-delete') }
              </s-button>
              <s-button
                disabled={ isBusy || syncBlocked || details.onHold || !details.canDeleteOrSync }
                loading={ pendingAction === 'sync' }
                onClick={ syncOrder }
              >
                { i18n.translate('status-block-sync') }
              </s-button>
            </s-stack>

            { confirmingDelete && (
              <s-banner tone="warning">
                <s-stack direction="block" gap="base">
                  <s-text>{ i18n.translate('status-block-delete-confirm') }</s-text>
                  <s-stack direction="inline" gap="small">
                    <s-button tone="critical" disabled={ isBusy } onClick={ deleteOrder }>
                      { i18n.translate('status-block-delete-yes') }
                    </s-button>
                    <s-button onClick={ () => { setConfirmingDelete(false); } }>
                      { i18n.translate('status-block-cancel') }
                    </s-button>
                  </s-stack>
                </s-stack>
              </s-banner>
            ) }
          </s-stack>
        ) }

        { view === 'notFound' && (
          <s-stack direction="block" gap="base">
            <s-text>{ i18n.translate('status-block-not-found') }</s-text>
            <s-stack direction="inline" gap="small">
              <s-button
                disabled={ isBusy || syncBlocked }
                loading={ pendingAction === 'sync' }
                onClick={ syncOrder }
              >
                { i18n.translate('status-block-sync') }
              </s-button>
            </s-stack>
          </s-stack>
        ) }

        { view === 'error' && (
          <s-text-area
            label={ i18n.translate('status-block-error') }
            value={ errorText }
            rows={ 10 }
            readOnly
          />
        ) }
      </s-stack>
    </s-admin-block>
  );
}
