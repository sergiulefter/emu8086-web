stack segment
dw 4 dup(1)
stack ends
stk segment stack
dw 8 dup(?)
stk ends
code segment
s: mov ax, 1
code ends
end s
