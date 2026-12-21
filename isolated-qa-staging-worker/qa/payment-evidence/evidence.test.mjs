import "./job-credit/credit.test.mjs";
import "./job-settlement/settlement.test.mjs";
import "./job-settlement/ordering.test.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import * as api from "./evidence.mjs";
import {readKenjiPaymentQaEvidence} from "../../../admin-worker/src/kenji-payment-qa-evidence.mjs";
import {runEvidenceContracts} from "./contracts.mjs";
test("payment QA evidence contracts",async()=>{const r=await runEvidenceContracts(api,readKenjiPaymentQaEvidence);assert.ok(r.passed>=30);});
