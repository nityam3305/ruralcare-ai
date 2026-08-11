import assert from "node:assert/strict";import test from "node:test";
import{canCreateOrder,canExecuteTask,requiresCompletionDoubleCheck}from"./careOrders.js";
test("doctor and nurse controls stay role-specific",()=>{assert.equal(canCreateOrder("doctor"),true);assert.equal(canCreateOrder("nurse"),false);assert.equal(canExecuteTask("nurse"),true);assert.equal(canExecuteTask("doctor"),false);assert.equal(canExecuteTask("hospital-admin"),false);});
test("blood task double-check is explicit",()=>assert.equal(requiresCompletionDoubleCheck({requiresDoubleCheck:true}),true));
