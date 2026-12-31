package main

import (
	"encoding/json"
	"testing"

	"github.com/hyperledger/fabric-chaincode-go/shimtest"
	"github.com/hyperledger/fabric-contract-api-go/contractapi"
)

func TestModelAndConfidenceAreRecordedOnlyWhenSupplied(t *testing.T) {
	chaincode, err := contractapi.NewChaincode(&AgenticLedgerContract{})
	if err != nil {
		t.Fatalf("create chaincode: %v", err)
	}
	stub := shimtest.NewMockStub("agentic-ledger", chaincode)

	invoke := func(args ...string) []byte {
		t.Helper()
		raw := make([][]byte, len(args))
		for i, arg := range args {
			raw[i] = []byte(arg)
		}
		response := stub.MockInvoke("tx-"+args[0]+args[1], raw)
		if response.Status != 200 {
			t.Fatalf("%s %s: %s", args[0], args[1], response.Message)
		}
		return response.Payload
	}

	cases := []struct {
		id, model, confidence string
		wantConfidence        interface{}
	}{
		{"unknown", "", "", nil},
		{"zero", "model-under-test", "0", float64(0)},
		{"supplied", "model-under-test", "0.4", 0.4},
	}

	for _, c := range cases {
		invoke("RecordStateTransition", c.id, "org", "task", "0xABC", "delegation",
			"PENDING_REVIEW", "COMPLETED", "CHECKER_APPROVAL", "GENESIS", "maker", "checker",
			"[]", "LOW", "V1.0", "policy", "data", c.model, c.confidence, "AI_AGENT", "[]", "", "", "0")

		// QueryReceipt also checks the receipt against the contract's return schema.
		var receipt map[string]interface{}
		if err := json.Unmarshal(invoke("QueryReceipt", c.id), &receipt); err != nil {
			t.Fatalf("%s: %v", c.id, err)
		}

		confidence, hasConfidence := receipt["confidenceScore"]
		if hasConfidence != (c.wantConfidence != nil) || confidence != c.wantConfidence {
			t.Errorf("%s: confidenceScore = %v (present %v), want %v", c.id, confidence, hasConfidence, c.wantConfidence)
		}
		model, hasModel := receipt["modelVersion"]
		if hasModel != (c.model != "") || (hasModel && model != c.model) {
			t.Errorf("%s: modelVersion = %v (present %v), want %q", c.id, model, hasModel, c.model)
		}
	}
}
