use std::collections::{HashMap, HashSet};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionDagNode {
    pub id: String,
    pub parent_id: Option<String>,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionDagValidation {
    pub valid: bool,
    pub root_count: usize,
    pub node_count: usize,
    pub error: Option<String>,
}

/// Validates that a version tree forms an acyclic forest/tree with valid parent pointers.
pub fn validate_version_dag(nodes: &[VersionDagNode]) -> VersionDagValidation {
    if nodes.is_empty() {
        return VersionDagValidation {
            valid: false,
            root_count: 0,
            node_count: 0,
            error: Some("Version tree cannot be empty".into()),
        };
    }

    let mut parent_map: HashMap<&str, Option<&str>> = HashMap::new();
    let mut root_count = 0usize;

    for node in nodes {
        if parent_map.contains_key(node.id.as_str()) {
            return VersionDagValidation {
                valid: false,
                root_count,
                node_count: nodes.len(),
                error: Some(format!("Duplicate node id: {}", node.id)),
            };
        }
        if node.parent_id.is_none() {
            root_count += 1;
        }
        parent_map.insert(node.id.as_str(), node.parent_id.as_deref());
    }

    for node in nodes {
        if let Some(pid) = node.parent_id.as_deref() {
            if !parent_map.contains_key(pid) {
                return VersionDagValidation {
                    valid: false,
                    root_count,
                    node_count: nodes.len(),
                    error: Some(format!("Missing parent {} for node {}", pid, node.id)),
                };
            }
        }

        // Cycle check walking upward
        let mut seen = HashSet::new();
        let mut cur: Option<&str> = Some(node.id.as_str());
        while let Some(id) = cur {
            if !seen.insert(id) {
                return VersionDagValidation {
                    valid: false,
                    root_count,
                    node_count: nodes.len(),
                    error: Some(format!("Cycle detected at node {}", id)),
                };
            }
            cur = parent_map.get(id).copied().flatten();
        }
    }

    VersionDagValidation {
        valid: root_count >= 1,
        root_count,
        node_count: nodes.len(),
        error: if root_count == 0 {
            Some("No root node found".into())
        } else {
            None
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_branching_version_tree() {
        let nodes = vec![
            VersionDagNode { id: "v0".into(), parent_id: None, timestamp: "2026-12-22T09:00:00Z".into() },
            VersionDagNode { id: "v1".into(), parent_id: Some("v0".into()), timestamp: "2026-12-22T10:00:00Z".into() },
            VersionDagNode { id: "a1".into(), parent_id: Some("v1".into()), timestamp: "2026-12-22T11:00:00Z".into() },
            VersionDagNode { id: "b1".into(), parent_id: Some("v1".into()), timestamp: "2026-12-22T12:00:00Z".into() },
        ];
        let res = validate_version_dag(&nodes);
        assert!(res.valid);
        assert_eq!(res.root_count, 1);
    }

    #[test]
    fn detects_cycle_in_version_tree() {
        let nodes = vec![
            VersionDagNode { id: "v0".into(), parent_id: Some("v1".into()), timestamp: "2026-12-22T09:00:00Z".into() },
            VersionDagNode { id: "v1".into(), parent_id: Some("v0".into()), timestamp: "2026-12-22T10:00:00Z".into() },
        ];
        let res = validate_version_dag(&nodes);
        assert!(!res.valid);
    }
}
