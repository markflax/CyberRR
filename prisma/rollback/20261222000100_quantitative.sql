-- Rollback G19 quantitative analysis (tables only; enum types kept).

DROP TRIGGER IF EXISTS quant_simulation_result_integrity ON "QuantSimulationResult";
DROP FUNCTION IF EXISTS quant_result_integrity();
DROP TRIGGER IF EXISTS quant_analysis_input_org ON "QuantAnalysisInput";
DROP FUNCTION IF EXISTS quant_input_same_org();
DROP TRIGGER IF EXISTS quant_mitigation_scenario_org ON "QuantMitigationScenario";
DROP TRIGGER IF EXISTS quant_input_integrity ON "QuantAnalysisInput";
DROP TRIGGER IF EXISTS quant_scenario_integrity ON "QuantMitigationScenario";
DROP FUNCTION IF EXISTS quant_scenario_locked();
DROP TRIGGER IF EXISTS quant_analysis_integrity ON "QuantAnalysis";
DROP FUNCTION IF EXISTS quant_analysis_integrity();

DROP TABLE IF EXISTS "QuantSimulationResult";
DROP TABLE IF EXISTS "QuantAnalysisInput";
DROP TABLE IF EXISTS "QuantMitigationScenario";
DROP TABLE IF EXISTS "QuantAnalysis";