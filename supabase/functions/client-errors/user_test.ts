import { assertEquals } from "jsr:@std/assert@1";
import { bearerToken, resolveVerifiedUserId } from "./user.ts";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";

function lookupReturning(value: string | null) {
  let calls = 0;
  const lookup = async (_token: string) => {
    calls++;
    return value;
  };
  return { lookup, calls: () => calls };
}

Deno.test("bearerToken parses only Bearer headers", () => {
  assertEquals(bearerToken("Bearer abc.def.ghi"), "abc.def.ghi");
  assertEquals(bearerToken("bearer  tok "), "tok");
  assertEquals(bearerToken("Basic dXNlcjpwYXNz"), null);
  assertEquals(bearerToken(null), null);
});

Deno.test("no token gives null without calling the auth lookup", async () => {
  const { lookup, calls } = lookupReturning(USER_ID);
  assertEquals(await resolveVerifiedUserId(null, "anon", lookup), null);
  assertEquals(calls(), 0);
});

Deno.test("the anon key is not a user token", async () => {
  const { lookup, calls } = lookupReturning(USER_ID);
  assertEquals(await resolveVerifiedUserId("Bearer anon", "anon", lookup), null);
  assertEquals(calls(), 0);
});

Deno.test("an invalid token gives null, not an error", async () => {
  const rejected = async () => {
    throw new Error("invalid JWT");
  };
  assertEquals(await resolveVerifiedUserId("Bearer forged", "anon", rejected), null);
  const { lookup } = lookupReturning(null);
  assertEquals(await resolveVerifiedUserId("Bearer forged", "anon", lookup), null);
});

Deno.test("a verified token yields the user id only when it is a UUID", async () => {
  const { lookup } = lookupReturning(USER_ID);
  assertEquals(await resolveVerifiedUserId("Bearer good", "anon", lookup), USER_ID);
  const { lookup: nonUuid } = lookupReturning("not-a-uuid");
  assertEquals(await resolveVerifiedUserId("Bearer good", "anon", nonUuid), null);
});
