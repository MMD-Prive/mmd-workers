import test from "node:test";
import assert from "node:assert/strict";
import {handleKenjiSignupQa,makeKenjiSignupCheckout,signupEntry} from "./signup-handoff.mjs";
import {runSignupContracts} from "./signup-contracts.mjs";
test("Kenji QA membership signup contracts",async()=>{const result=await runSignupContracts({handleKenjiSignupQa,makeKenjiSignupCheckout,signupEntry});assert.equal(result.passed,27);});
