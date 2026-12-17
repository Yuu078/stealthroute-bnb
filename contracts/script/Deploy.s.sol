// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {StealthRouteVault} from "../src/StealthRouteVault.sol";

interface VmScript {
    function startBroadcast() external;
    function stopBroadcast() external;
}

contract DeployScript {
    VmScript private constant vm = VmScript(address(uint160(uint256(keccak256("hevm cheat code")))));

    function run() external returns (StealthRouteVault deployed) {
        vm.startBroadcast();
        deployed = new StealthRouteVault();
        vm.stopBroadcast();
    }
}
