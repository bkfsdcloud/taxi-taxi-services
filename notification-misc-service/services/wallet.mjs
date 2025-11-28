import { invokeAsync } from "../index.mjs";

export const wallet = async (event) => {
  console.log("Wallet Event: ", typeof event, event);
  const path = event.path;
  const httpMethod = event.httpMethod;
  const queryParams = event.queryStringParameters || {};
  const { requestContext, body } = event;
  const { authorizer, stage } = requestContext;

  const { userId, role } = authorizer;

  // if (role !== "DRIVER") {
  //   return {
  //     statusCode: 404,
  //     body: JSON.stringify({
  //       message: "Wallet is applicable only for drivers",
  //     }),
  //   };
  // }

  if (path.endsWith("/create") && httpMethod === "POST") {
    const query = `
      INSERT INTO wallet (
        user_id, user_type
      )
      VALUES ($1, $2)
      RETURNING id, balance;
    `;

    const params = [authorizer?.userId, role];

    const result = await invokeAsync("DataAccessService", {
      source: "postgres",
      query,
      params,
      options: { returning: true },
      action: "save",
    });

    if (result.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(result.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        const rows = JSON.parse(cacheResponse.body).rows;

        if (rows) {
          return {
            statusCode: 200,
            body: JSON.stringify({
              data: { walletId: rows[0].id, balance: rows[0].balance },
              message: "Successfully Created Wallet!",
            }),
          };
        }
      }
    }
  } else if (path.endsWith("/transaction") && httpMethod === "POST") {
    const query = `
      SELECT balance, id FROM wallet WHERE user_id = $1;
    `;

    const params = [authorizer?.userId];

    const result = await invokeAsync("DataAccessService", {
      source: "postgres",
      query,
      params,
      options: { returning: true },
      action: "save",
    });

    if (result.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(result.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        const rows = JSON.parse(cacheResponse.body).rows;

        if (rows) {
          let balance = parseFloat(rows[0].balance);
          const walletId = rows[0].id;
          const { referenceId, amount, type, paymentMethod, remarks } =
            JSON.parse(body);

          if (type === "DEBIT") {
            if (amount > balance && paymentMethod !== "ADMIN_ADJUSTMENT") {
              return {
                statusCode: 200,
                body: JSON.stringify({
                  data: { amount, balance },
                  message: "Insufficient balance!",
                }),
              };
            }
            balance -= parseFloat(amount);
          } else {
            balance += parseFloat(amount);
          }

          const queries = [
            {
              query:
                "INSERT INTO wallet_transactions (wallet_id, type, amount, payment_method, reference_id, remarks) VALUES ($1, $2, $3, $4, $5, $6)",
              params: [
                walletId,
                type,
                amount,
                paymentMethod,
                referenceId,
                remarks,
              ],
            },
            {
              query: `UPDATE wallet SET balance = $2  WHERE id = $1`,
              params: [walletId, balance],
            },
          ];
          const dbResult = await invokeAsync("DataAccessService", {
            source: "postgres",
            query: queries,
            action: "multi",
          });

          if (dbResult.$metadata.httpStatusCode === 200) {
            const cacheResponse = JSON.parse(
              new TextDecoder().decode(dbResult.Payload)
            );
            console.log("Response from postgres lambda:", cacheResponse);
            if (cacheResponse.statusCode === 200 && cacheResponse.body) {
              return {
                statusCode: 200,
                body: JSON.stringify({
                  data: { balance, type },
                  message: "Transaction completed!",
                }),
              };
            }
          }
        }
      }
    }
  } else if (path.endsWith("/transaction") && httpMethod === "GET") {
    const query = `
      SELECT wt.id, w.balance, wallet_id, type, amount, payment_method, reference_id, remarks, wt.created_at from wallet w join 
      wallet_transactions wt on (w.id = wt.wallet_id) WHERE w.user_id = $1 order by wt.created_at desc;
    `;

    const params = [authorizer?.userId];

    const result = await invokeAsync("DataAccessService", {
      source: "postgres",
      query,
      params,
      options: { returning: true },
      action: "get",
    });

    if (result.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(result.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        const rows = JSON.parse(cacheResponse.body).rows;

        if (rows) {
          const balance = parseFloat(rows[0]?.balance);
          const walletId = parseFloat(rows[0]?.wallet_id);
          return {
            statusCode: 200,
            body: JSON.stringify({
              data: { balance: balance || 0.0, walletId, transactions: rows },
              message: "Retrieved Wallet transactions",
            }),
          };
        }
      }
      return {
        statusCode: 200,
        body: JSON.stringify({
          message: "No transactions available",
        }),
      };
    }
  }

  return {
    statusCode: 200,
    body: JSON.stringify({
      message: "Path invalid in Wallet service",
    }),
  };
};
