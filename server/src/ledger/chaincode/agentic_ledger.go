package main

import (
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/hyperledger/fabric-contract-api-go/contractapi"
)

// AgentTrustReceipt represents a governed state transition in an institutional workflow
type AgentTrustReceipt struct {
	ID              string    `json:"id"`
	OrgID           string    `json:"orgId"`
	TaskID          string    `json:"taskId"`
	SessionHex      string    `json:"sessionHex"`
	DelegationID    string    `json:"delegationId"`

	PreviousState string `json:"previousState"`
	NewState      string `json:"newState"`
	EventType     string `json:"eventType"`
	ParentHash    string `json:"parentHash"`

	MakerAgent   string `json:"makerAgent"`
	CheckerAgent string `json:"checkerAgent"`

	AuthorityScope []string `json:"authorityScope"`
	RiskLevel      string   `json:"riskLevel"`

	PolicyVersion string `json:"policyVersion"`
	PolicyHash    string `json:"policyHash"`

	DatasetHash string `json:"datasetHash"`

	// Both are left out of the receipt when nobody supplied a value.
	// ConfidenceScore is an interface because the contract API rejects *float64;
	// it holds a float64 or nil, so a supplied 0 is still written.
	ModelVersion    string      `json:"modelVersion,omitempty" metadata:"modelVersion,optional"`
	ConfidenceScore interface{} `json:"confidenceScore,omitempty" metadata:"confidenceScore,optional"`

	Timestamp  time.Time `json:"timestamp"`
	Actor      string    `json:"actor"`
	Signatures []string  `json:"signatures"`

	// Spawn-tree fields (populated for AGENT_SPAWNED events; empty string / 0 otherwise)
	ParentAgentDid string `json:"parentAgentDid"`
	ChildAgentDid  string `json:"childAgentDid"`
	SpawnDepth     int    `json:"spawnDepth"`
}

// AgenticLedgerContract defines the smart contract for LENS trust state transitions
type AgenticLedgerContract struct {
	contractapi.Contract
}

// RecordStateTransition commits a governed state change to the ledger.
// Args 20-22 (parentAgentDid, childAgentDid, spawnDepth) are set to
// "", "", "0" for non-spawn events. modelVersion and confidenceScore are ""
// when unknown.
func (s *AgenticLedgerContract) RecordStateTransition(
	ctx contractapi.TransactionContextInterface,
	id string,
	orgID string,
	taskID string,
	sessionHex string,
	delegationID string,
	previousState string,
	newState string,
	eventType string,
	parentHash string,
	makerAgent string,
	checkerAgent string,
	authorityScope []string,
	riskLevel string,
	policyVersion string,
	policyHash string,
	datasetHash string,
	modelVersion string,
	confidenceScore string,
	actor string,
	signatures []string,
	parentAgentDid string,
	childAgentDid string,
	spawnDepth int,
) error {
	exists, err := s.ReceiptExists(ctx, id)
	if err != nil {
		return err
	}
	if exists {
		return fmt.Errorf("the state transition %s already exists", id)
	}

	txTimestamp, err := ctx.GetStub().GetTxTimestamp()
	if err != nil {
		return fmt.Errorf("failed to read transaction timestamp: %v", err)
	}

	var confidence interface{}
	if confidenceScore != "" {
		value, err := strconv.ParseFloat(confidenceScore, 64)
		if err != nil {
			return fmt.Errorf("confidenceScore %q is not a number", confidenceScore)
		}
		confidence = value
	}

	receipt := AgentTrustReceipt{
		ID:              id,
		OrgID:           orgID,
		TaskID:          taskID,
		SessionHex:      sessionHex,
		DelegationID:    delegationID,
		PreviousState:   previousState,
		NewState:        newState,
		EventType:       eventType,
		ParentHash:      parentHash,
		MakerAgent:      makerAgent,
		CheckerAgent:    checkerAgent,
		AuthorityScope:  authorityScope,
		RiskLevel:       riskLevel,
		PolicyVersion:   policyVersion,
		PolicyHash:      policyHash,
		DatasetHash:     datasetHash,
		ModelVersion:    modelVersion,
		ConfidenceScore: confidence,
		Timestamp:       time.Unix(txTimestamp.Seconds, int64(txTimestamp.Nanos)).UTC(),
		Actor:           actor,
		Signatures:      signatures,
		ParentAgentDid:  parentAgentDid,
		ChildAgentDid:   childAgentDid,
		SpawnDepth:      spawnDepth,
	}

	receiptBytes, err := json.Marshal(receipt)
	if err != nil {
		return err
	}

	return ctx.GetStub().PutState(id, receiptBytes)
}

// QueryReceipt returns the receipt stored in the world state with given id
func (s *AgenticLedgerContract) QueryReceipt(ctx contractapi.TransactionContextInterface, id string) (*AgentTrustReceipt, error) {
	receiptBytes, err := ctx.GetStub().GetState(id)
	if err != nil {
		return nil, fmt.Errorf("failed to read from world state: %v", err)
	}

	if receiptBytes == nil {
		return nil, fmt.Errorf("the receipt %s does not exist", id)
	}

	var receipt AgentTrustReceipt
	err = json.Unmarshal(receiptBytes, &receipt)
	if err != nil {
		return nil, err
	}

	return &receipt, nil
}

// ReceiptExists returns true when receipt with given ID exists in world state
func (s *AgenticLedgerContract) ReceiptExists(ctx contractapi.TransactionContextInterface, id string) (bool, error) {
	receiptBytes, err := ctx.GetStub().GetState(id)
	if err != nil {
		return false, fmt.Errorf("failed to read from world state: %v", err)
	}

	return receiptBytes != nil, nil
}

// QueryByTask returns all receipts for a specific task
func (s *AgenticLedgerContract) QueryByTask(ctx contractapi.TransactionContextInterface, taskID string) ([]*AgentTrustReceipt, error) {
	queryString := fmt.Sprintf(`{"selector":{"taskId":"%s"}}`, taskID)
	resultsIterator, err := ctx.GetStub().GetQueryResult(queryString)
	if err != nil {
		return nil, err
	}
	defer resultsIterator.Close()

	var receipts []*AgentTrustReceipt
	for resultsIterator.HasNext() {
		queryResponse, err := resultsIterator.Next()
		if err != nil {
			return nil, err
		}

		var receipt AgentTrustReceipt
		err = json.Unmarshal(queryResponse.Value, &receipt)
		if err != nil {
			return nil, err
		}
		receipts = append(receipts, &receipt)
	}

	return receipts, nil
}

// GetTaskHistory is the name used by the API service.
func (s *AgenticLedgerContract) GetTaskHistory(ctx contractapi.TransactionContextInterface, taskID string) ([]*AgentTrustReceipt, error) {
	return s.QueryByTask(ctx, taskID)
}

func main() {
	chaincode, err := contractapi.NewChaincode(&AgenticLedgerContract{})
	if err != nil {
		fmt.Printf("Error creating agentic-ledger chaincode: %s", err)
		return
	}

	if err := chaincode.Start(); err != nil {
		fmt.Printf("Error starting agentic-ledger chaincode: %s", err)
	}
}
