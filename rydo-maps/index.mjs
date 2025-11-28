import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { Client } from "@googlemaps/google-maps-services-js";

const client = new Client({});
const lambda = new LambdaClient({ region: "ap-south-1" });

export const handler = async (event) => {
  const path = event.path;
  const queryParams = event.queryStringParameters || {};
  console.log("event : ", event);

  try {
    const key = getKey(path, queryParams);
    const result = await lambda.send(
      new InvokeCommand({
        FunctionName: "DataAccessService",
        InvocationType: "RequestResponse",
        Payload: Buffer.from(
          JSON.stringify({ source: "redis", path: path, action: "get", key })
        ),
      })
    );

    if (result.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(result.Payload)
      );
      console.log("Response from lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200 && cacheResponse?.body !== "null") {
        return cacheResponse;
      }
    }

    if (path.endsWith("/route")) {
      const {
        origin,
        destination,
        mode = "driving",
        vehicle = "car",
        category = "standard",
      } = queryParams;

      if (!origin || !destination) {
        return {
          statusCode: 400,
          body: JSON.stringify({
            message: "origin and destination are required",
          }),
        };
      }

      if (
        isNaN(origin.replaceAll(/[.,]/g, "")) ||
        isNaN(destination.replaceAll(/[.,]/g, ""))
      ) {
        return {
          statusCode: 200,
          body: JSON.stringify({
            message: `Invalid origin and destination: ${origin} : ${destination}`,
          }),
        };
      }
      const response = await client.directions({
        params: {
          origin,
          destination,
          mode,
          key: process.env.GOOGLE_MAPS_API_KEY,
        },
        timeout: 10000,
      });

      const route = response.data.routes[0];
      const leg = route.legs[0];
      const query = `select id, vehicle_type "vehicleType", category, base_fare "baseFare",  per_km "perKmRate", per_min "perMinuteRate",
       min_fare "minimumFare", surge_multiplier "surgeMultiplier", night_surge_multiplier "nightSurgeMultiplier", waiting_charge_per_min "waitingChargePerMin", 
       commission_percent "commissionPercent"  from fare_config where city_id = 1 and vehicle_type = 'car' and active is true;`;
      let fareConfigs = [];

      const result = await lambda.send(
        new InvokeCommand({
          FunctionName: "DataAccessService",
          InvocationType: "RequestResponse",
          Payload: Buffer.from(
            JSON.stringify({ source: "postgres", query, action: "get" })
          ),
        })
      );

      const parsedResponse = parseResponse(result, "object");
      if (parsedResponse.statusCode === 200) {
        fareConfigs = parsedResponse.body?.rows;
      }
      if (!fareConfigs?.length) {
        console.log("No fare config pulling default");
        fareConfigs = defaultConfig();
      }
      console.log("fare_config: ", fareConfigs);
      const durationMin = Math.round(leg.duration.value / 60);
      const distanceKm = Math.round(leg.distance.value / 1000);
      const fares = calculateFare(distanceKm, durationMin, fareConfigs);

      const dataset = {
        distance: leg.distance.text,
        duration: leg.duration.text,
        distanceKm: distanceKm,
        durationMin: durationMin,
        start_address: leg.start_address,
        end_address: leg.end_address,
        start_coords: {
          lat: leg.start_location.lat,
          lng: leg.start_location.lng,
        },
        end_coords: { lat: leg.end_location.lat, lng: leg.end_location.lng },
        steps: leg.steps,
        fares: fares,
      };

      if (dataset) {
        // dataset is large
        // cacheData({...queryParams, path: path, action: 'CACHE', data: dataset});
      }

      return {
        statusCode: 200,
        body: JSON.stringify(dataset),
      };
    } else if (path.endsWith("/autocomplete")) {
      const { input } = queryParams;
      if (!input) {
        return {
          statusCode: 400,
          body: JSON.stringify({ message: "input query is required" }),
        };
      }

      const response = await client.placeAutocomplete({
        params: {
          input,
          key: process.env.GOOGLE_MAPS_API_KEY,
          location: "11.89632,77.85228",
          radius: 422223,
          strictbounds: true,
        },
      });

      const predictions = response.data.predictions.map((p) => ({
        description: p.structured_formatting?.main_text,
        place_id: p.place_id,
        secondaryText: p.structured_formatting?.secondary_text,
      }));

      if (predictions?.length) {
        cacheData({
          key,
          value: predictions,
          action: "save",
          options: { ex: 60 },
        });
      }

      return {
        statusCode: 200,
        body: JSON.stringify({
          predictions,
        }),
      };
    } else if (path.endsWith("/address")) {
      const { lat, lng } = queryParams;
      const params = {
        latlng: { lat, lng },
        key: process.env.GOOGLE_MAPS_API_KEY,
      };

      const response = await client.reverseGeocode({
        params,
      });
      const dataset = {
        description: response.data.results?.[0]?.formatted_address || null,
        place_id: response.data.results?.[0]?.place_id || null,
        city:
          getIdentity(
            response.data.results?.[0]?.address_components,
            "locality"
          ) || null,
        district:
          getIdentity(
            response.data.results?.[0]?.address_components,
            "administrative_area_level_3"
          ) || null,
        state:
          getIdentity(
            response.data.results?.[0]?.address_components,
            "administrative_area_level_1"
          ) || null,
      };

      if (dataset) {
        cacheData({ key, value: dataset, action: "save", options: { ex: 60 } });
      }
      return {
        statusCode: 200,
        body: JSON.stringify(dataset),
      };
    } else if (path.endsWith("/coords")) {
      const { placeId } = queryParams;

      const response = await client.placeDetails({
        params: {
          place_id: placeId,
          key: process.env.GOOGLE_MAPS_API_KEY,
        },
      });

      const dataset = response.data.result.geometry.location;
      console.log("Coordinates:", dataset);

      if (dataset) {
        cacheData({ key, value: dataset, action: "save", options: { ex: 60 } });
      }
      return {
        statusCode: 200,
        body: JSON.stringify(dataset),
      };
    }
    return {
      statusCode: 404,
      body: JSON.stringify({ message: "Path not found" }),
    };
  } catch (err) {
    console.error(err);
    return {
      statusCode: 500,
      body: JSON.stringify({ message: err.message }),
    };
  }
};

function getIdentity(addressComponents, type) {
  if (addressComponents) {
    for (const comp of addressComponents) {
      if (comp?.types?.includes(type)) {
        return comp?.long_name;
      }
    }
  }
  return null;
}

function cacheData(payload) {
  lambda.send(
    new InvokeCommand({
      FunctionName: "DataAccessService",
      InvocationType: "Event",
      Payload: Buffer.from(JSON.stringify({ ...payload, source: "redis" })),
    })
  );
}

function calculateFare(
  distanceKm,
  durationMin,
  fareConfigs,
  isNightRide = false
) {
  const result = {};
  for (const config of fareConfigs) {
    let fare =
      parseFloat(config.baseFare) +
      distanceKm * parseFloat(config.perKmRate) +
      durationMin * (parseFloat(config.perMinuteRate) || 0);

    if (config.surgeMultiplier) {
      fare = fare * parseFloat(config.surgeMultiplier);
    }

    if (isNightRide && config.nightSurgeMultiplier) {
      fare = fare * parseFloat(config.nightSurgeMultiplier);
    }

    if (fare < config.minimumFare) {
      fare = parseFloat(config.minimumFare);
    }

    const commissionPercent = parseFloat(config.commissionPercent) || 0;
    const commissionAmount = (fare * commissionPercent) / 100;
    const driverEarning = fare - commissionAmount;

    result[config.category] = {
      fare: Math.round(fare),
      commissionPercent: commissionPercent,
      commissionAmount: Math.round(commissionAmount),
      driverEarning: Math.round(driverEarning),
    };
  }
  return result;
}

function getKey(path, params) {
  var key = "";
  if (path.endsWith("/route")) {
    const {
      origin,
      destination,
      mode = "driving",
      vehicle = "car",
      category = "standard",
    } = params;
    key = `map:route:${origin}:${destination}`;
  } else if (path.endsWith("/autocomplete")) {
    const { input } = params;
    key = `map:suggestion:${input}`;
  } else if (path.endsWith("/address")) {
    const { lat, lng } = params;
    key = `map:address:${lat}:${lng}`;
  } else if (path.endsWith("/coords")) {
    const { placeId } = params;
    key = `map:coords:${placeId}`;
  }

  return key;
}

function defaultConfig() {
  return [
    {
      category: "standard",
      baseFare: 35,
      perKmRate: 11,
      // perMinuteRate: 1.2,
      // surgeMultiplier: 1.1,
      minimumFare: 50,
    },
    {
      category: "premium",
      baseFare: 60,
      perKmRate: 15,
      // perMinuteRate: 1.5,
      // surgeMultiplier: 1.1,
      minimumFare: 90,
    },
    {
      category: "luxury",
      baseFare: 100,
      perKmRate: 22,
      // perMinuteRate: 2,
      // surgeMultiplier: 1.1,
      minimumFare: 100,
    },
    {
      category: "executive",
      baseFare: 150,
      perKmRate: 30,
      // perMinuteRate: 3,
      // surgeMultiplier: 1.2,
      minimumFare: 250,
    },
  ];
}

export function parseResponse(response, returnType) {
  if (response.$metadata.httpStatusCode === 200) {
    try {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(response.Payload)
      );
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        let body = null;
        if (typeof cacheResponse.body === returnType) {
          body = cacheResponse.body;
        } else {
          body =
            returnType === "string"
              ? JSON.stringify(cacheResponse.body)
              : JSON.parse(cacheResponse.body);
          console.log("Parsed and return");
        }
        return {
          statusCode: 200,
          body: body,
        };
      }
    } catch (error) {
      console.log("Error while parsing response: ", error);
    }
  }
  return {
    statusCode: response.$metadata.httpStatusCode,
  };
}
